const fs = require("node:fs/promises");
const path = require("node:path");
const {
  IGNORED_DIRECTORIES,
  MAX_ARCHIVE_FILE_BYTES,
  MAX_SOURCE_FILES,
  SOURCE_EXTENSIONS,
} = require("./analysisConfig");

class RepositoryScanError extends Error {
  constructor(message, statusCode = 422) {
    super(message);
    this.name = "RepositoryScanError";
    this.statusCode = statusCode;
  }
}

const isTestPath = (filePath) =>
  /(?:^|\/)__tests__\/|(?:^|\/)(?:test|tests|spec|specs)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(
    filePath
  );

const countPhysicalLines = (source) => {
  if (!source.length) return 0;
  const lines = source.split(/\r\n|\n|\r/);
  if (/(?:\r\n|\n|\r)$/.test(source)) lines.pop();
  return lines.length;
};

const scanRepository = async (rootDirectory) => {
  const files = [];
  const manifests = [];

  const walk = async (directory) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;

      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name.toLowerCase())) {
          await walk(absolutePath);
        }
        continue;
      }

      if (!entry.isFile()) continue;

      const relativePath = path
        .relative(rootDirectory, absolutePath)
        .split(path.sep)
        .join("/");

      if (entry.name === "package.json") {
        const stat = await fs.stat(absolutePath);
        if (stat.size > 512 * 1024) {
          throw new RepositoryScanError(
            `Package manifest is too large: ${relativePath}`,
            413
          );
        }
        try {
          manifests.push({
            path: relativePath,
            directory: path.posix.dirname(relativePath),
            content: JSON.parse(await fs.readFile(absolutePath, "utf8")),
          });
        } catch (error) {
          if (error instanceof SyntaxError) {
            manifests.push({
              path: relativePath,
              directory: path.posix.dirname(relativePath),
              error: "Invalid package.json",
            });
          } else {
            throw error;
          }
        }
        continue;
      }

      const extension = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(extension)) continue;

      const stat = await fs.stat(absolutePath);
      if (stat.size > MAX_ARCHIVE_FILE_BYTES) {
        throw new RepositoryScanError(
          `Source file exceeds the per-file limit: ${relativePath}`,
          413
        );
      }
      if (files.length >= MAX_SOURCE_FILES) {
        throw new RepositoryScanError("Repository contains too many source files", 413);
      }

      const source = await fs.readFile(absolutePath, "utf8");
      const bytes = Buffer.byteLength(source, "utf8");
      if (bytes > MAX_ARCHIVE_FILE_BYTES) {
        throw new RepositoryScanError(
          `Source file exceeds the per-file limit: ${relativePath}`,
          413
        );
      }

      files.push({
        path: relativePath,
        extension,
        bytes,
        lines: countPhysicalLines(source),
        source,
        isTestFile: isTestPath(relativePath),
      });
    }
  };

  await walk(rootDirectory);

  if (files.length === 0) {
    throw new RepositoryScanError(
      "The ZIP contains no supported JavaScript or JSX source files",
      422
    );
  }

  return { files, manifests };
};

module.exports = {
  RepositoryScanError,
  countPhysicalLines,
  isTestPath,
  scanRepository,
};
