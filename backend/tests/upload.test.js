const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const express = require("express");

const Project = require("../models/Project");
const errorHandler = require("../middleware/errorHandler");
const processUpload = require("../middleware/processUpload");
const { MAX_UPLOAD_BYTES } = require("../services/analysisConfig");

const withUploadServer = async (testRequest) => {
  const app = express();
  app.post(
    "/upload",
    (req, _res, next) => {
      req.user = { userId: "owner-id" };
      req.project = { _id: "project-id" };
      next();
    },
    processUpload,
    (req, res) =>
      res.status(201).json({
        fileName: req.file.originalname,
        size: req.file.size,
      })
  );
  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();

  try {
    await testRequest(`http://127.0.0.1:${port}/upload`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
};

const makeForm = (fileName, bytes) => {
  const form = new FormData();
  form.append(
    "file",
    new Blob([bytes], { type: "application/zip" }),
    fileName
  );
  return form;
};

test("Multipart middleware accepts a .zip field and passes its bytes onward", async () => {
  await withUploadServer(async (url) => {
    const response = await fetch(url, {
      method: "POST",
      body: makeForm("repository.zip", Buffer.from("zip bytes")),
    });

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      fileName: "repository.zip",
      size: 9,
    });
  });
});

test("Multipart upload rejects non-ZIP names and records failed status", async () => {
  const originalUpdateOne = Project.updateOne;
  let observedFilter;
  let observedUpdate;
  Project.updateOne = async (filter, update) => {
    observedFilter = filter;
    observedUpdate = update;
    return { matchedCount: 1 };
  };

  try {
    await withUploadServer(async (url) => {
      const response = await fetch(url, {
        method: "POST",
        body: makeForm("source.txt", Buffer.from("not a ZIP")),
      });

      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { message: "Upload a .zip archive" });
    });
    assert.equal(observedFilter.ownerId, "owner-id");
    assert.equal(observedUpdate.$set.uploadStatus, "failed");
  } finally {
    Project.updateOne = originalUpdateOne;
  }
});

test("Multipart upload rejects files larger than the configured maximum", async () => {
  const originalUpdateOne = Project.updateOne;
  let observedUpdate;
  Project.updateOne = async (_filter, update) => {
    observedUpdate = update;
    return { matchedCount: 1 };
  };

  try {
    await withUploadServer(async (url) => {
      const tooLarge = Buffer.alloc(MAX_UPLOAD_BYTES + 1);
      const response = await fetch(url, {
        method: "POST",
        body: makeForm("oversized.zip", tooLarge),
      });

      assert.equal(response.status, 413);
      assert.deepEqual(await response.json(), {
        message: "Uploaded file exceeds the 10 MB limit",
      });
    });
    assert.equal(observedUpdate.$set.uploadStatus, "failed");
  } finally {
    Project.updateOne = originalUpdateOne;
  }
});

test("Private upload storage generates unique safe names and removes failed uploads", async () => {
  const temporaryDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "devsense-upload-test-")
  );
  const previousDirectory = process.env.UPLOAD_DIRECTORY;
  const servicePath = require.resolve("../services/uploadStorageService");

  try {
    process.env.UPLOAD_DIRECTORY = temporaryDirectory;
    delete require.cache[servicePath];
    const { removeUploadedArchive, saveUploadedArchive } = require(servicePath);
    const first = await saveUploadedArchive(Buffer.from("first ZIP"));
    const second = await saveUploadedArchive(Buffer.from("second ZIP"));

    assert.match(first.storedFileName, /^[0-9a-f-]{36}\.zip$/i);
    assert.notEqual(first.storedFileName, second.storedFileName);
    assert.equal((await fs.readFile(first.filePath)).toString(), "first ZIP");
    await removeUploadedArchive(first.filePath);
    await assert.rejects(fs.access(first.filePath));
    await assert.rejects(
      removeUploadedArchive(path.join(temporaryDirectory, "..", "outside.zip")),
      /outside the private upload directory/
    );

    await removeUploadedArchive(second.filePath);
  } finally {
    delete require.cache[servicePath];
    if (previousDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
    else process.env.UPLOAD_DIRECTORY = previousDirectory;
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }
});

test("Private storage can safely clean archives from an explicitly retained old directory", async () => {
  const oldDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "devsense-upload-old-")
  );
  const currentDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "devsense-upload-current-")
  );
  const previousDirectory = process.env.UPLOAD_DIRECTORY;
  const previousDirectories = process.env.UPLOAD_DIRECTORY_PREVIOUS;
  const servicePath = require.resolve("../services/uploadStorageService");

  try {
    process.env.UPLOAD_DIRECTORY = oldDirectory;
    delete process.env.UPLOAD_DIRECTORY_PREVIOUS;
    delete require.cache[servicePath];
    const oldStorage = require(servicePath);
    const archive = await oldStorage.saveUploadedArchive(Buffer.from("old archive"));

    process.env.UPLOAD_DIRECTORY = currentDirectory;
    process.env.UPLOAD_DIRECTORY_PREVIOUS = oldDirectory;
    delete require.cache[servicePath];
    const currentStorage = require(servicePath);
    await currentStorage.removeUploadedArchive(archive.filePath);
    await assert.rejects(fs.access(archive.filePath));
    await assert.rejects(
      currentStorage.removeUploadedArchive(
        path.join(path.dirname(oldDirectory), "outside", archive.storedFileName)
      ),
      /outside the private upload directory/
    );
  } finally {
    delete require.cache[servicePath];
    if (previousDirectory === undefined) delete process.env.UPLOAD_DIRECTORY;
    else process.env.UPLOAD_DIRECTORY = previousDirectory;
    if (previousDirectories === undefined) {
      delete process.env.UPLOAD_DIRECTORY_PREVIOUS;
    } else {
      process.env.UPLOAD_DIRECTORY_PREVIOUS = previousDirectories;
    }
    await fs.rm(oldDirectory, { recursive: true, force: true });
    await fs.rm(currentDirectory, { recursive: true, force: true });
  }
});
