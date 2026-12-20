const fs = require("node:fs/promises");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");
const yauzl = require("yauzl");
const {
  IGNORED_DIRECTORIES,
  MAX_ARCHIVE_ENTRY_BYTES,
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_EXPANDED_BYTES,
  MAX_ARCHIVE_FILE_BYTES,
  MAX_ARCHIVE_PATH_BYTES,
  MAX_ARCHIVE_PATH_DEPTH,
  SOURCE_EXTENSIONS,
} = require("./analysisConfig");

class ArchiveError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "ArchiveError";
    this.statusCode = statusCode;
  }
}

const safeEntryPath = (rootDirectory, fileName) => {
  if (
    typeof fileName !== "string" ||
    !fileName ||
    fileName.includes("\0") ||
    fileName.includes("\\") ||
    fileName.includes(":") ||
    fileName.startsWith("/") ||
    Buffer.byteLength(fileName, "utf8") > MAX_ARCHIVE_PATH_BYTES ||
    /^[a-z]:/i.test(fileName)
  ) {
    throw new ArchiveError("ZIP contains an unsafe entry path");
  }

  const segments = fileName.split("/").filter((segment) => segment && segment !== ".");
  if (
    !segments.length ||
    segments.length > MAX_ARCHIVE_PATH_DEPTH ||
    segments.some(
      (segment) =>
        segment === ".." ||
        /[. ]$/.test(segment) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)
    )
  ) {
    throw new ArchiveError("ZIP contains an unsafe entry path");
  }

  const root = path.resolve(rootDirectory);
  const destination = path.resolve(root, ...segments);
  if (!destination.startsWith(`${root}${path.sep}`)) {
    throw new ArchiveError("ZIP entry resolves outside the extraction directory");
  }

  return {
    destination,
    relativePath: segments.join("/"),
  };
};

const isAllowedFile = (fileName) => {
  const baseName = path.posix.basename(fileName).toLowerCase();
  const extension = path.posix.extname(fileName).toLowerCase();
  return (
    ["package.json", "jsconfig.json", "tsconfig.json"].includes(baseName) ||
    SOURCE_EXTENSIONS.has(extension) ||
    [".css", ".json"].includes(extension)
  );
};

const extractRepositoryArchive = async (archiveBuffer, destinationRoot) => {
  if (!Buffer.isBuffer(archiveBuffer) || !archiveBuffer.length) {
    throw new ArchiveError("A non-empty ZIP archive is required");
  }

  let zipFile;
  try {
    zipFile = await yauzl.fromBufferPromise(archiveBuffer, {
      decodeStrings: true,
      strictFileNames: true,
      validateEntrySizes: true,
    });
  } catch {
    throw new ArchiveError("The uploaded file is not a valid ZIP archive");
  }

  try {
    if (zipFile.entryCount > MAX_ARCHIVE_ENTRIES) {
      throw new ArchiveError("ZIP contains too many entries", 413);
    }

    await fs.mkdir(destinationRoot, { recursive: true });

    const seenPaths = new Set();
    let declaredExpandedBytes = 0;
    let extractedFiles = 0;

    for await (const entry of zipFile.eachEntry()) {
      const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
      const unixType = unixMode & 0xf000;
      const directory =
        entry.fileName.endsWith("/") || unixType === 0x4000;
      if (directory && (entry.fileName === "." || entry.fileName === "./")) {
        continue;
      }

      const { destination, relativePath } = safeEntryPath(
        destinationRoot,
        entry.fileName
      );
      const canonicalPath = relativePath.normalize("NFC").toLowerCase();
      if (seenPaths.has(canonicalPath)) {
        throw new ArchiveError("ZIP contains duplicate entry paths");
      }
      seenPaths.add(canonicalPath);

      if (unixType && unixType !== 0x4000 && unixType !== 0x8000) {
        throw new ArchiveError("ZIP contains a symbolic link or special file");
      }
      if (directory) continue;

      if (
        !Number.isSafeInteger(entry.uncompressedSize) ||
        entry.uncompressedSize < 0 ||
        !Number.isSafeInteger(entry.compressedSize) ||
        entry.compressedSize < 0
      ) {
        throw new ArchiveError("ZIP contains invalid file size metadata");
      }

      declaredExpandedBytes += entry.uncompressedSize;
      if (declaredExpandedBytes > MAX_ARCHIVE_EXPANDED_BYTES) {
        throw new ArchiveError("ZIP expands beyond the allowed size", 413);
      }
      if (entry.uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) {
        throw new ArchiveError("ZIP contains a file larger than the allowed limit", 413);
      }
      if (
        entry.uncompressedSize > 0 &&
        (entry.compressedSize === 0 ||
          entry.uncompressedSize / entry.compressedSize > 200)
      ) {
        throw new ArchiveError("ZIP contains an excessive compression ratio", 413);
      }

      const segments = relativePath.split("/");
      if (
        segments.some((segment) =>
          IGNORED_DIRECTORIES.has(segment.toLowerCase())
        ) ||
        !isAllowedFile(relativePath)
      ) {
        continue;
      }
      if (entry.uncompressedSize > MAX_ARCHIVE_FILE_BYTES) {
        throw new ArchiveError(
          "Source file exceeds the per-file extraction limit",
          413
        );
      }

      await fs.mkdir(path.dirname(destination), { recursive: true });
      let actualFileBytes = 0;
      const limiter = new Transform({
        transform(chunk, _encoding, callback) {
          actualFileBytes += chunk.length;
          if (actualFileBytes > MAX_ARCHIVE_FILE_BYTES) {
            callback(
              new ArchiveError("ZIP entry exceeded the allowed expanded size", 413)
            );
            return;
          }
          callback(null, chunk);
        },
      });

      const readStream = await zipFile.openReadStreamPromise(entry);
      await pipeline(
        readStream,
        limiter,
        require("node:fs").createWriteStream(destination, {
          flags: "wx",
          mode: 0o600,
        })
      );

      if (actualFileBytes !== entry.uncompressedSize) {
        throw new ArchiveError("ZIP entry size did not match its directory record");
      }
      extractedFiles += 1;
    }

    return { extractedFiles };
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    if (error.code === "EEXIST") {
      throw new ArchiveError("ZIP contains conflicting file paths");
    }
    throw new ArchiveError("ZIP could not be safely extracted");
  } finally {
    zipFile.close();
  }
};

module.exports = {
  ArchiveError,
  extractRepositoryArchive,
  safeEntryPath,
};
