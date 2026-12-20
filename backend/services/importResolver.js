const path = require("node:path");
const { RESOLUTION_EXTENSIONS } = require("./analysisConfig");

const resolveLocalImport = (importerPath, specifier, knownFiles) => {
  if (!specifier.startsWith(".")) return { kind: "external" };

  const normalized = path.posix.normalize(
    path.posix.join(path.posix.dirname(importerPath), specifier)
  );
  if (normalized === ".." || normalized.startsWith("../")) {
    return { kind: "unresolved" };
  }

  const candidates = [normalized];
  const extension = path.posix.extname(normalized);

  if (extension) {
    const withoutExtension = normalized.slice(0, -extension.length);
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(`${withoutExtension}${fallbackExtension}`);
    }
  } else {
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(`${normalized}${fallbackExtension}`);
    }
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(
        path.posix.join(normalized, `index${fallbackExtension}`)
      );
    }
  }

  const match = candidates.find((candidate) => knownFiles.has(candidate));
  return match ? { kind: "local", target: match } : { kind: "unresolved" };
};

const packageNameFromSpecifier = (specifier) => {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return null;
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0];
};

module.exports = { packageNameFromSpecifier, resolveLocalImport };
