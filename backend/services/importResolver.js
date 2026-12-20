const path = require("node:path");
const { RESOLUTION_EXTENSIONS } = require("./analysisConfig");

const stripImportQuery = (specifier) => specifier.split(/[?#]/, 1)[0];

const resolveSourcePath = (basePath, knownFiles) => {
  const normalized = path.posix.normalize(basePath).replace(/^\.\//, "");
  if (normalized === ".." || normalized.startsWith("../")) return null;

  const candidates = [normalized];
  const extension = path.posix.extname(normalized);

  if (extension) {
    if (RESOLUTION_EXTENSIONS.includes(extension.toLowerCase())) {
      return knownFiles.has(normalized) ? normalized : null;
    }
    const withoutExtension = normalized.slice(0, -extension.length);
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(`${withoutExtension}${fallbackExtension}`);
    }
  } else {
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(`${normalized}${fallbackExtension}`);
    }
    for (const fallbackExtension of RESOLUTION_EXTENSIONS) {
      candidates.push(path.posix.join(normalized, `index${fallbackExtension}`));
    }
  }

  return candidates.find((candidate) => knownFiles.has(candidate)) || null;
};

const isAssetImport = (specifier) =>
  /\.(?:css|json|scss|sass|less|svg|png|jpe?g|gif|webp|woff2?|ttf|ico)$/i.test(
    stripImportQuery(specifier)
  );

const resolveAlias = (specifier, configs, knownFiles) => {
  for (const config of configs) {
    const options = config.content?.compilerOptions;
    const paths = options?.paths;
    if (!paths || typeof paths !== "object" || Array.isArray(paths)) continue;

    const configDirectory = path.posix.dirname(config.path);
    const baseUrl = path.posix.normalize(
      path.posix.join(configDirectory, options.baseUrl || ".")
    );
    const aliases = Object.entries(paths)
      .filter((entry) => Array.isArray(entry[1]))
      .sort(([left], [right]) => right.length - left.length);

    for (const [pattern, targets] of aliases) {
      const wildcardIndex = pattern.indexOf("*");
      let wildcard = "";
      if (wildcardIndex === -1) {
        if (specifier !== pattern) continue;
      } else {
        if (pattern.indexOf("*", wildcardIndex + 1) !== -1) continue;
        const prefix = pattern.slice(0, wildcardIndex);
        const suffix = pattern.slice(wildcardIndex + 1);
        if (
          !specifier.startsWith(prefix) ||
          !specifier.endsWith(suffix) ||
          specifier.length < prefix.length + suffix.length
        ) {
          continue;
        }
        wildcard = specifier.slice(
          prefix.length,
          specifier.length - suffix.length
        );
      }

      for (const target of targets) {
        if (typeof target !== "string") continue;
        const targetPath = target.replace("*", wildcard);
        const resolved = resolveSourcePath(
          path.posix.join(baseUrl, targetPath),
          knownFiles
        );
        if (resolved) return { kind: "local", target: resolved };
      }
    }
  }

  return null;
};

const resolveLocalImport = (
  importerPath,
  specifier,
  knownFiles,
  configs = [],
  knownPaths = knownFiles
) => {
  const cleanSpecifier = stripImportQuery(specifier);
  const extension = path.posix.extname(cleanSpecifier).toLowerCase();

  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    const basePath = specifier.startsWith("/")
      ? cleanSpecifier.slice(1)
      : path.posix.join(path.posix.dirname(importerPath), cleanSpecifier);
    const resolved = resolveSourcePath(basePath, knownFiles);
    if (resolved) return { kind: "local", target: resolved };
    if (isAssetImport(specifier)) return { kind: "asset" };
    if (extension && knownPaths.has(path.posix.normalize(basePath))) {
      if (/\.(?:ts|tsx|mts|cts)$/i.test(cleanSpecifier)) {
        return { kind: "unresolved" };
      }
      return { kind: "asset" };
    }
    return { kind: "unresolved" };
  }

  const alias = resolveAlias(cleanSpecifier, configs, knownFiles);
  if (alias) return alias;
  if (isAssetImport(specifier)) {
    return /^(?:\.|\/|@\/|~\/|#)/.test(specifier)
      ? { kind: "asset" }
      : { kind: "external" };
  }
  if (/^(?:@\/|~\/|#)/.test(specifier)) return { kind: "unresolved" };
  if (extension && !RESOLUTION_EXTENSIONS.includes(extension)) {
    return { kind: "ignored" };
  }
  return { kind: "external" };
};

const packageNameFromSpecifier = (specifier) => {
  if (
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    /^(?:@\/|~\/|#\/|#)/.test(specifier)
  ) {
    return null;
  }
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0];
};

module.exports = {
  packageNameFromSpecifier,
  resolveLocalImport,
  stripImportQuery,
};
