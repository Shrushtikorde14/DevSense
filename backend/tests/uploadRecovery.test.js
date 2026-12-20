const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const mongoose = require("mongoose");
const yazl = require("yazl");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");

let uploadDirectory;
let previousUploadDirectory;
let storage;
let uploadController;

test.before(async () => {
  previousUploadDirectory = process.env.UPLOAD_DIRECTORY;
  uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-upload-job-"));
  process.env.UPLOAD_DIRECTORY = uploadDirectory;
  const storagePath = require.resolve("../services/uploadStorageService");
  const controllerPath = require.resolve("../controllers/uploadController");
  delete require.cache[storagePath];
  delete require.cache[controllerPath];
  storage = require(storagePath);
  uploadController = require(controllerPath);
});

test.after(async () => {
  if (previousUploadDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
  else process.env.UPLOAD_DIRECTORY = previousUploadDirectory;
  await fs.rm(uploadDirectory, { recursive: true, force: true });
});

const createZip = (entries) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const chunks = [];
    zip.outputStream.on("data", (chunk) => chunks.push(chunk));
    zip.outputStream.once("error", reject);
    zip.outputStream.once("end", () => resolve(Buffer.concat(chunks)));
    for (const entry of entries) {
      zip.addBuffer(Buffer.from(entry.content), entry.name);
    }
    zip.end();
  });

const responseRecorder = () => ({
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
});

const withUploadMocks = async (options, callback) => {
  const methods = [
    [Project, "findOne"],
    [Project, "updateOne"],
    [Project, "exists"],
    [Analysis, "create"],
    [Analysis, "deleteOne"],
    [Dependency, "create"],
    [Dependency, "deleteMany"],
    [Review, "insertMany"],
    [Review, "deleteMany"],
  ];
  const originals = methods.map(([model, method]) => [model, method, model[method]]);
  const calls = [];
  const projectId = options.projectId || new mongoose.Types.ObjectId();
  const ownerId = options.ownerId || new mongoose.Types.ObjectId();
  let projectState = "active";
  let analysisId;

  Project.findOne = (filter) => {
    calls.push(["project-find", filter]);
    return {
      select: async () => ({
        _id: projectId,
        ownerId,
        uploadedFilePath: options.previousArchivePath || null,
      }),
    };
  };
  Project.updateOne = async (filter, update) => {
    calls.push(["project-update", filter, update]);
    if (update.$set?.analysisStatus === "processing") {
      projectState = "processing";
      return { matchedCount: 1 };
    }
    if (update.$set?.analysisStatus === "completed") {
      if (options.loseLease) return { matchedCount: 0 };
      projectState = "completed";
      return { matchedCount: 1 };
    }
    if (update.$set?.analysisStatus === "failed") {
      projectState = "failed";
      return { matchedCount: 1 };
    }
    return { matchedCount: 1 };
  };
  Project.exists = async (filter) => {
    calls.push(["project-exists", filter]);
    return projectState === "processing" ? { _id: projectId } : null;
  };
  Analysis.create = async (document) => {
    calls.push(["analysis-create", document]);
    analysisId = new mongoose.Types.ObjectId();
    return {
      ...document,
      _id: analysisId,
      createdAt: new Date(),
    };
  };
  Analysis.deleteOne = async (filter) => {
    calls.push(["analysis-delete", filter]);
    return { deletedCount: 1 };
  };
  Dependency.create = async (document) => {
    calls.push(["dependency-create", document]);
    return document;
  };
  Dependency.deleteMany = async (filter) => {
    calls.push(["dependency-delete", filter]);
    return { deletedCount: 1 };
  };
  Review.insertMany = async (documents) => {
    calls.push(["review-insert", documents]);
    return documents;
  };
  Review.deleteMany = async (filter) => {
    calls.push(["review-delete", filter]);
    return { deletedCount: 1 };
  };

  try {
    await callback({ calls, projectId, ownerId, getAnalysisId: () => analysisId });
  } finally {
    for (const [model, method, original] of originals) model[method] = original;
  }
};

const uploadRequest = (fileBuffer, projectId, ownerId, fileName = "repo.zip") => {
  const response = responseRecorder();
  return uploadController
    .uploadAndAnalyze(
      {
        file: {
          buffer: fileBuffer,
          originalname: fileName,
          size: fileBuffer.length,
        },
        project: { _id: projectId },
        user: { userId: ownerId },
      },
      response
    )
    .then(() => response);
};

test("Successful repeated upload persists a new history record and replaces only the old archive", async () => {
  const archive = await createZip([
    {
      name: "repo/src/index.jsx",
      content: "export const total = 42;",
    },
  ]);
  const previous = await storage.saveUploadedArchive(Buffer.from("previous archive"));

  await withUploadMocks(
    { previousArchivePath: previous.filePath },
    async ({ calls, projectId, ownerId }) => {
      const response = await uploadRequest(archive, projectId, ownerId);

      assert.equal(response.statusCode, 201);
      assert.ok(response.body.analysisId);
      const analysis = calls.find(([name]) => name === "analysis-create")[1];
      const dependency = calls.find(([name]) => name === "dependency-create")[1];
      assert.equal(analysis.analysisJobId, dependency.analysisJobId);
      assert.equal(
        calls.find(
          ([name, _filter, update]) =>
            name === "project-update" && update.$set?.analysisStatus === "completed"
        )[2].$unset.analysisJobId,
        1
      );
      await assert.rejects(fs.access(previous.filePath));
      const currentPath = calls.find(
        ([name, _filter, update]) =>
          name === "project-update" && update.$set?.analysisStatus === "completed"
      )[2].$set.uploadedFilePath;
      await fs.access(currentPath);
      await storage.removeUploadedArchive(currentPath);
    }
  );
});

test("A superseded upload lease rolls back its own records and archive", async () => {
  const archive = await createZip([
    { name: "repo/src/index.js", content: "export const total = 42;" },
  ]);
  await withUploadMocks({ loseLease: true }, async ({ calls, projectId, ownerId }) => {
    const response = await uploadRequest(archive, projectId, ownerId);

    assert.equal(response.statusCode, 409);
    assert.equal(calls.some(([name]) => name === "analysis-delete"), true);
    assert.equal(calls.some(([name]) => name === "review-delete"), true);
    assert.deepEqual(await fs.readdir(uploadDirectory), []);
  });
});

test("Corrupted ZIP upload marks the project failed without persisting an archive", async () => {
  await withUploadMocks({}, async ({ calls, projectId, ownerId }) => {
    const response = await uploadRequest(
      Buffer.from("not actually a zip archive"),
      projectId,
      ownerId,
      "misleading.zip"
    );

    assert.equal(response.statusCode, 400);
    assert.match(response.body.message, /not a valid ZIP/);
    assert.equal(calls.some(([name]) => name === "analysis-create"), false);
    assert.equal(
      calls.some(
        ([name, _filter, update]) =>
          name === "project-update" && update.$set?.analysisStatus === "failed"
      ),
      true
    );
    assert.deepEqual(await fs.readdir(uploadDirectory), []);
  });
});
