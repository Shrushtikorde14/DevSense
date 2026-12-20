const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const uploadDirectory = path.resolve(
  process.env.UPLOAD_DIRECTORY || path.join(__dirname, "..", "uploads")
);

const saveUploadedArchive = async (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new TypeError("A non-empty ZIP archive buffer is required");
  }

  await fs.mkdir(uploadDirectory, { recursive: true, mode: 0o700 });
  const storedFileName = `${randomUUID()}.zip`;
  const filePath = path.join(uploadDirectory, storedFileName);

  await fs.writeFile(filePath, buffer, { flag: "wx", mode: 0o600 });
  return { filePath, storedFileName };
};

const removeUploadedArchive = async (filePath) => {
  if (typeof filePath !== "string" || !filePath) return;

  const resolvedPath = path.resolve(filePath);
  const relativePath = path.relative(uploadDirectory, resolvedPath);
  if (
    path.dirname(resolvedPath) !== uploadDirectory ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i.test(
      path.basename(resolvedPath)
    ) ||
    path.isAbsolute(relativePath) ||
    relativePath.startsWith("..")
  ) {
    throw new Error("Refusing to remove an upload outside the private upload directory");
  }

  await fs.rm(resolvedPath, { force: true });
};

module.exports = { removeUploadedArchive, saveUploadedArchive };
