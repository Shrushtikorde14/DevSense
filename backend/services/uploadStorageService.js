const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const uploadDirectory = path.resolve(
  process.env.UPLOAD_DIRECTORY || path.join(__dirname, "..", "uploads")
);
const previousUploadDirectories = (process.env.UPLOAD_DIRECTORY_PREVIOUS || "")
  .split(",")
  .map((directory) => directory.trim())
  .filter(Boolean)
  .map((directory) => path.resolve(directory));
const allowedUploadDirectories = [
  ...new Set([uploadDirectory, ...previousUploadDirectories]),
];
const ARCHIVE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const saveUploadedArchive = async (buffer, archiveId = randomUUID()) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new TypeError("A non-empty ZIP archive buffer is required");
  }
  if (typeof archiveId !== "string" || !ARCHIVE_ID_PATTERN.test(archiveId)) {
    throw new TypeError("A valid upload archive ID is required");
  }

  await fs.mkdir(uploadDirectory, { recursive: true, mode: 0o700 });
  const storedFileName = `${archiveId}.zip`;
  const filePath = path.join(uploadDirectory, storedFileName);

  await fs.writeFile(filePath, buffer, { flag: "wx", mode: 0o600 });
  return { filePath, storedFileName };
};

const removeUploadedArchive = async (filePath) => {
  if (typeof filePath !== "string" || !filePath) return;

  const resolvedPath = path.resolve(filePath);
  const owningDirectory = allowedUploadDirectories.find(
    (directory) => path.dirname(resolvedPath) === directory
  );
  const relativePath = owningDirectory
    ? path.relative(owningDirectory, resolvedPath)
    : null;
  if (
    !owningDirectory ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i.test(
      path.basename(resolvedPath)
    ) ||
    path.isAbsolute(relativePath) ||
    relativePath.includes(path.sep)
  ) {
    throw new Error("Refusing to remove an upload outside the private upload directory");
  }

  await fs.rm(resolvedPath, { force: true });
};

const removeUploadedArchiveForJob = async (archiveId) => {
  if (typeof archiveId !== "string" || !ARCHIVE_ID_PATTERN.test(archiveId)) {
    throw new TypeError("A valid upload archive ID is required");
  }
  for (const directory of allowedUploadDirectories) {
    await removeUploadedArchive(path.join(directory, `${archiveId}.zip`));
  }
};

module.exports = {
  removeUploadedArchive,
  removeUploadedArchiveForJob,
  saveUploadedArchive,
};
