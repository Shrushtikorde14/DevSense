const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");

let uploadDirectory;
let previousUploadDirectory;
let uploadStorageService;
let projectController;

test.before(async () => {
  previousUploadDirectory = process.env.UPLOAD_DIRECTORY;
  uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-project-delete-"));
  process.env.UPLOAD_DIRECTORY = uploadDirectory;

  const storagePath = require.resolve("../services/uploadStorageService");
  delete require.cache[storagePath];
  uploadStorageService = require(storagePath);

  const cleanupPath = require.resolve("../services/projectCleanupService");
  delete require.cache[cleanupPath];
  const controllerPath = require.resolve("../controllers/projectController");
  delete require.cache[controllerPath];
  projectController = require(controllerPath);
});

test.after(async () => {
  if (previousUploadDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
  else process.env.UPLOAD_DIRECTORY = previousUploadDirectory;
  await fs.rm(uploadDirectory, { recursive: true, force: true });
});

function responseRecorder() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function withModelMocks(options, callback) {
  const methods = [
    [Project, "findOneAndUpdate"],
    [Project, "findOne"],
    [Project, "deleteOne"],
    [Project, "updateOne"],
    [Analysis, "find"],
    [Analysis, "deleteMany"],
    [Dependency, "deleteMany"],
    [Review, "deleteMany"],
  ];
  const originals = methods.map(([model, method]) => [model, method, model[method]]);
  const calls = [];
  const project = {
    _id: options.projectId,
    ownerId: options.ownerId,
    analysisStatus: options.analysisStatus || "completed",
    deletionStatus: "deleting",
    uploadedFilePath: options.archivePath || null,
  };

  Project.findOneAndUpdate = (filter, update) => {
    calls.push(["claim", filter, update]);
    return {
      select: async () =>
        options.claimed === false
          ? null
          : { ...project, deletionLeaseId: update.$set.deletionLeaseId },
    };
  };
  Project.findOne = (filter) => {
    calls.push(["find-owned", filter]);
    return {
      select: async () =>
        options.existing === false
          ? null
          : { ...project, deletionStatus: options.existingDeletionStatus || "active" },
    };
  };
  Project.deleteOne = async (filter) => {
    calls.push(["project-delete", filter]);
    if (options.leaseLost) return { deletedCount: 0 };
    if (options.failAt === "project") throw new Error("project deletion failed");
    return { deletedCount: 1 };
  };
  Project.updateOne = async (filter, update) => {
    calls.push(["project-status", filter, update]);
    return { matchedCount: 1 };
  };
  Analysis.find = (filter) => {
    calls.push(["analysis-find", filter]);
    return {
      select: () => ({
        lean: async () => options.analyses || [{ _id: new mongoose.Types.ObjectId() }],
      }),
    };
  };
  Analysis.deleteMany = async (filter) => {
    calls.push(["analysis-delete", filter]);
    if (options.failAt === "analysis") throw new Error("analysis deletion failed");
    return { deletedCount: (options.analyses || []).length };
  };
  Dependency.deleteMany = async (filter) => {
    calls.push(["dependency-delete", filter]);
    if (options.failAt === "dependency") throw new Error("dependency deletion failed");
    return { deletedCount: 1 };
  };
  Review.deleteMany = async (filter) => {
    calls.push(["review-delete", filter]);
    if (options.failAt === "review") throw new Error("review deletion failed");
    return { deletedCount: 1 };
  };

  try {
    await callback({ calls, project });
  } finally {
    for (const [model, method, original] of originals) model[method] = original;
  }
}

async function deleteRequest(projectId, ownerId) {
  const response = responseRecorder();
  await projectController.deleteProject(
    { params: { id: projectId.toString() }, user: { userId: ownerId } },
    response
  );
  return response;
}

test("Project deletion removes related records, the archive, and the owned project", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const archive = await uploadStorageService.saveUploadedArchive(Buffer.from("archive"));

  await withModelMocks({ ownerId, projectId, archivePath: archive.filePath }, async ({ calls }) => {
    const response = await deleteRequest(projectId, ownerId);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { message: "Project deleted successfully" });
    assert.equal(calls.find(([name]) => name === "dependency-delete")[1].projectId, projectId);
    assert.equal(calls.find(([name]) => name === "review-delete")[1].projectId, projectId);
    assert.equal(calls.find(([name]) => name === "analysis-delete")[1].projectId, projectId);
    assert.equal(calls.find(([name]) => name === "project-delete")[1].ownerId, ownerId);
    assert.equal(
      calls.find(([name]) => name === "project-delete")[1].deletionLeaseId,
      calls.find(([name]) => name === "claim")[2].$set.deletionLeaseId
    );
    await assert.rejects(fs.access(archive.filePath));
  });
});

test("Project deletion removes dependencies, reviews, and every historical analysis", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const analyses = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()]
    .map((_id) => ({ _id }));

  await withModelMocks({ ownerId, projectId, analyses }, async ({ calls }) => {
    const response = await deleteRequest(projectId, ownerId);

    assert.equal(response.statusCode, 200);
    const found = calls.find(([name]) => name === "analysis-find");
    const removed = calls.find(([name]) => name === "analysis-delete");
    assert.equal(found[1].projectId, projectId);
    assert.deepEqual(removed[1]._id.$in, analyses.map((analysis) => analysis._id));
    assert.equal(calls.filter(([name]) => name === "dependency-delete").length, 1);
    assert.equal(calls.filter(([name]) => name === "review-delete").length, 1);
  });
});

test("A user cannot delete another user's project", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const otherUserId = new mongoose.Types.ObjectId();

  await withModelMocks({ ownerId, projectId, claimed: false, existing: false }, async ({ calls }) => {
    const response = await deleteRequest(projectId, otherUserId);

    assert.equal(response.statusCode, 404);
    assert.equal(
      calls.find(([name]) => name === "claim")[1].ownerId.toString(),
      otherUserId.toString()
    );
    assert.equal(calls.some(([name]) => name.endsWith("-delete")), false);
  });
});

test("Project deletion succeeds when its archive is already missing", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const missingArchive = path.join(uploadDirectory, `${randomUUID()}.zip`);

  await withModelMocks(
    { ownerId, projectId, archivePath: missingArchive },
    async ({ calls }) => {
      const response = await deleteRequest(projectId, ownerId);

      assert.equal(response.statusCode, 200);
      assert.equal(calls.some(([name]) => name === "project-delete"), true);
    }
  );
});

test("A database cleanup failure is reported and leaves the project retryable", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();

  await withModelMocks(
    { ownerId, projectId, failAt: "review" },
    async ({ calls }) => {
      const response = await deleteRequest(projectId, ownerId);

      assert.equal(response.statusCode, 500);
      assert.match(response.body.message, /cleanup is incomplete/i);
      assert.equal(calls.some(([name]) => name === "dependency-delete"), true);
      assert.equal(calls.some(([name]) => name === "project-delete"), false);
      assert.ok(
        calls.find(([name]) => name === "claim")[1].$or[0].deletionStatus.$in.includes(
          "cleanup_failed"
        )
      );
      const statusUpdate = calls.find(([name]) => name === "project-status");
      assert.equal(statusUpdate[1].ownerId, ownerId);
      assert.equal(
        statusUpdate[1].deletionLeaseId,
        calls.find(([name]) => name === "claim")[2].$set.deletionLeaseId
      );
      assert.equal(statusUpdate[2].$set.deletionStatus, "cleanup_failed");
    }
  );
});

test("A failed cleanup can be retried and complete idempotently", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const options = { ownerId, projectId, failAt: "review" };

  await withModelMocks(options, async ({ calls }) => {
    const failed = await deleteRequest(projectId, ownerId);
    assert.equal(failed.statusCode, 500);

    options.failAt = undefined;
    const retried = await deleteRequest(projectId, ownerId);
    assert.equal(retried.statusCode, 200);
    assert.equal(
      calls.filter(([name]) => name === "dependency-delete").length,
      2
    );
    assert.equal(calls.filter(([name]) => name === "review-delete").length, 2);
    assert.equal(calls.filter(([name]) => name === "project-delete").length, 1);
    assert.ok(
      calls.some(
        ([name, filter]) =>
          name === "claim" &&
          filter.$or[0].deletionStatus.$in.includes("cleanup_failed")
      )
    );
  });
});

test("An archive cleanup failure is reported without deleting the project", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const originalRemoveArchive = uploadStorageService.removeUploadedArchive;
  uploadStorageService.removeUploadedArchive = async () => {
    const error = new Error("filesystem unavailable");
    error.code = "EACCES";
    throw error;
  };

  try {
    await withModelMocks(
      {
        ownerId,
        projectId,
        archivePath: path.join(uploadDirectory, `${randomUUID()}.zip`),
      },
      async ({ calls }) => {
        const response = await deleteRequest(projectId, ownerId);

        assert.equal(response.statusCode, 500);
        assert.match(response.body.message, /cleanup is incomplete/i);
        assert.equal(calls.some(([name]) => name === "project-delete"), false);
        assert.equal(
          calls.find(([name]) => name === "project-status")[2].$set.deletionStatus,
          "cleanup_failed"
        );
      }
    );
  } finally {
    uploadStorageService.removeUploadedArchive = originalRemoveArchive;
  }
});

test("Project deletion refuses to race an active repository analysis", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();

  await withModelMocks(
    {
      ownerId,
      projectId,
      claimed: false,
      existingDeletionStatus: "active",
      analysisStatus: "processing",
    },
    async ({ calls }) => {
      const response = await deleteRequest(projectId, ownerId);

      assert.equal(response.statusCode, 409);
      assert.equal(calls.some(([name]) => name.endsWith("-delete")), false);
    }
  );
});

test("A superseded cleanup lease cannot delete the project or mark another attempt failed", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();

  await withModelMocks(
    { ownerId, projectId, leaseLost: true },
    async ({ calls }) => {
      const response = await deleteRequest(projectId, ownerId);

      assert.equal(response.statusCode, 409);
      assert.match(response.body.message, /another request/);
      assert.equal(calls.some(([name]) => name === "project-status"), false);
    }
  );
});
