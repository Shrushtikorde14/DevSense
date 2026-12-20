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

test("Stale processing recovery cleans only the interrupted job and is retryable", async () => {
  const uploadDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "devsense-recovery-test-")
  );
  const previousDirectory = process.env.UPLOAD_DIRECTORY;
  process.env.UPLOAD_DIRECTORY = uploadDirectory;

  const storagePath = require.resolve("../services/uploadStorageService");
  const recoveryPath = require.resolve("../services/analysisRecoveryService");
  delete require.cache[storagePath];
  delete require.cache[recoveryPath];
  const storage = require(storagePath);
  const { recoverStaleAnalyses } = require(recoveryPath);

  const originalMethods = [
    [Project, "find"],
    [Project, "updateOne"],
    [Analysis, "deleteMany"],
    [Dependency, "deleteMany"],
    [Review, "deleteMany"],
  ].map(([model, method]) => [model, method, model[method]]);
  const projectId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const analysisJobId = randomUUID();
  const archive = await storage.saveUploadedArchive(
    Buffer.from("stale upload"),
    analysisJobId
  );
  const calls = [];
  let cleanupPending = false;
  let failReviews = true;

  Project.find = (filter) => {
    calls.push(["find", filter]);
    return {
      select: () => ({
        lean: async () => [
          {
            _id: projectId,
            ownerId,
            analysisJobId,
            analysisCleanupPending: cleanupPending,
          },
        ],
      }),
    };
  };
  Project.updateOne = async (filter, update) => {
    calls.push(["project-update", filter, update]);
    if (filter.analysisStatus === "processing") {
      cleanupPending = true;
      return { matchedCount: 1 };
    }
    if (filter.analysisCleanupPending) {
      cleanupPending = false;
      return { matchedCount: 1 };
    }
    return { matchedCount: 0 };
  };
  Review.deleteMany = async (filter) => {
    calls.push(["review-delete", filter]);
    if (failReviews) throw new Error("temporary review cleanup failure");
    return { deletedCount: 1 };
  };
  Dependency.deleteMany = async (filter) => {
    calls.push(["dependency-delete", filter]);
    return { deletedCount: 1 };
  };
  Analysis.deleteMany = async (filter) => {
    calls.push(["analysis-delete", filter]);
    return { deletedCount: 1 };
  };

  try {
    const first = await recoverStaleAnalyses(new Date(Date.now() + 10 * 60 * 1000));
    assert.deepEqual(first, { recovered: 0, failed: 1 });
    assert.equal(cleanupPending, true);
    await fs.access(archive.filePath);
    assert.equal(calls.find(([name]) => name === "review-delete")[1].analysisJobId, analysisJobId);
    assert.equal(
      calls.find(([name]) => name === "project-update")[1].ownerId.toString(),
      ownerId.toString()
    );

    failReviews = false;
    const second = await recoverStaleAnalyses(new Date(Date.now() + 10 * 60 * 1000));
    assert.deepEqual(second, { recovered: 1, failed: 0 });
    assert.equal(cleanupPending, false);
    await assert.rejects(fs.access(archive.filePath));
    assert.ok(
      calls.some(
        ([name, filter]) =>
          name === "analysis-delete" && filter.analysisJobId === analysisJobId
      )
    );
    assert.ok(
      calls.some(
        ([name, filter]) =>
          name === "dependency-delete" && filter.analysisJobId === analysisJobId
      )
    );
  } finally {
    for (const [model, method, original] of originalMethods) {
      model[method] = original;
    }
    delete require.cache[recoveryPath];
    delete require.cache[storagePath];
    if (previousDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
    else process.env.UPLOAD_DIRECTORY = previousDirectory;
    await fs.rm(uploadDirectory, { recursive: true, force: true });
  }
});
