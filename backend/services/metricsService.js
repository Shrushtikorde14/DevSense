const { packageNameFromSpecifier } = require("./importResolver");
const { LARGE_FILE_LINE_THRESHOLD } = require("./analysisConfig");

const countDuplicateCodeIndicators = (files) => {
  const lineFiles = new Map();

  for (const file of files) {
    const distinctLines = new Set(
      file.source
        .split(/\r\n|\n|\r/)
        .map((line) => line.trim())
        .filter(
          (line) =>
            line.length >= 40 &&
            !line.startsWith("//") &&
            !line.startsWith("*")
        )
    );

    for (const line of distinctLines) {
      if (!lineFiles.has(line)) lineFiles.set(line, new Set());
      lineFiles.get(line).add(file.path);
    }
  }

  return [...lineFiles.values()].filter((paths) => paths.size > 1).length;
};

const getDeclaredDependencies = (manifests, files) => {
  if (manifests.length !== 1 || manifests[0].error) return null;

  const manifest = manifests[0];
  if (
    !manifest.content ||
    typeof manifest.content !== "object" ||
    Array.isArray(manifest.content)
  ) {
    return null;
  }
  const directory = manifest.directory === "." ? "" : `${manifest.directory}/`;
  const importsInScope = new Set();

  for (const file of files) {
    if (directory && !file.path.startsWith(directory)) continue;
    for (const specifier of file.imports) {
      const packageName = packageNameFromSpecifier(specifier);
      if (packageName) importsInScope.add(packageName);
    }
  }

  const declared = new Set([
    ...Object.keys(asObject(manifest.content.dependencies)),
    ...Object.keys(asObject(manifest.content.devDependencies)),
    ...Object.keys(asObject(manifest.content.optionalDependencies)),
    ...Object.keys(asObject(manifest.content.peerDependencies)),
  ]);
  return [...declared].filter((dependency) => !importsInScope.has(dependency)).length;
};

const asObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};

const computeRepositoryMetrics = ({
  files,
  parsedByPath,
  graph,
  manifests,
  configs = [],
}) => {
  const parserErrors = [];
  for (const file of files) {
    const parseError = parsedByPath.get(file.path).parseError;
    if (parseError) parserErrors.push({ path: file.path, message: parseError });
  }
  for (const manifest of manifests) {
    if (manifest.error) {
      parserErrors.push({ path: manifest.path, message: manifest.error });
    }
  }

  for (const config of configs) {
    if (config.error) {
      parserErrors.push({ path: config.path, message: config.error });
    }
  }

  const totalLines = files.reduce((total, file) => total + file.lines, 0);
  const totalImports = [...parsedByPath.values()].reduce(
    (total, parsed) => total + parsed.imports.length,
    0
  );
  const totalExports = [...parsedByPath.values()].reduce(
    (total, parsed) => total + parsed.exports,
    0
  );
  const totalTodos = [...parsedByPath.values()].reduce(
    (total, parsed) => total + parsed.todoCount,
    0
  );
  const testFiles = files.filter((file) => file.isTestFile).length;

  return {
    totalFiles: files.length,
    totalLines,
    totalImports,
    totalExports,
    totalDependencies: graph.edges.length,
    largeFiles: graph.metricsByFile.filter(
      (file) => file.lines > LARGE_FILE_LINE_THRESHOLD
    ).length,
    duplicateCodeIndicators: countDuplicateCodeIndicators(files),
    circularDependencyCount: graph.circularDependencies.length,
    unusedDependencyCount: getDeclaredDependencies(
      manifests,
      files.map((file) => ({
        path: file.path,
        imports: parsedByPath.get(file.path).imports,
      }))
    ),
    testIndicator: { testFiles, hasTests: testFiles > 0, coveragePercentage: null },
    parserErrors,
    totalTodos,
  };
};

module.exports = { computeRepositoryMetrics, countDuplicateCodeIndicators };
