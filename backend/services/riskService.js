const {
  HEALTH_WEIGHTS,
  HIGH_FAN_OUT_THRESHOLD,
  HIGH_FUNCTION_COUNT_THRESHOLD,
  LARGE_FILE_LINE_THRESHOLD,
} = require("./analysisConfig");

const clampScore = (score) => Math.max(0, Math.min(100, Math.round(score)));
const countAt = (metrics, predicate) => metrics.filter(predicate).length;

const createFinding = (finding) => ({
  ...finding,
  description: finding.description.slice(0, 2000),
  recommendation: finding.recommendation.slice(0, 2000),
});

const assessRepository = ({ metrics, graph }) => {
  const findings = [];
  const largeFiles = graph.metricsByFile.filter(
    (file) => file.lines > LARGE_FILE_LINE_THRESHOLD
  );
  const highFanOutFiles = graph.metricsByFile.filter(
    (file) => file.fanOut > HIGH_FAN_OUT_THRESHOLD
  );

  for (const file of largeFiles) {
    findings.push(
      createFinding({
        fileName: file.path,
        issueType: "large-file",
        severity: "medium",
        description: `${file.path} has ${file.lines} physical lines, above the ${LARGE_FILE_LINE_THRESHOLD}-line heuristic.`,
        recommendation: "Review whether this module has separable responsibilities.",
      })
    );
  }

  for (const file of highFanOutFiles) {
    findings.push(
      createFinding({
        fileName: file.path,
        issueType: "high-fan-out",
        severity: "medium",
        description: `${file.path} imports ${file.fanOut} local modules, above the ${HIGH_FAN_OUT_THRESHOLD}-module heuristic.`,
        recommendation: "Review coupling and module boundaries.",
      })
    );
  }

  for (const cycle of graph.circularDependencies) {
    findings.push(
      createFinding({
        fileName: cycle[0],
        issueType: "circular-dependency",
        severity: "high",
        description: `This file is in a circular dependency component: ${cycle.join(" -> ")}.`,
        recommendation: "Inspect the cycle and consider introducing a lower-level shared module.",
      })
    );
  }

  for (const unresolved of graph.unresolvedImports) {
    findings.push(
      createFinding({
        fileName: unresolved.path,
        issueType: "unresolved-import",
        severity: "medium",
        description: `Could not resolve relative import "${unresolved.source}" from ${unresolved.path}.`,
        recommendation: "Check the relative path, supported extension, or directory index file.",
      })
    );
  }

  for (const parseError of metrics.parserErrors) {
    findings.push(
      createFinding({
        fileName: parseError.path,
        issueType: "parse-error",
        severity: "medium",
        description: `Static parsing failed for ${parseError.path}: ${parseError.message}.`,
        recommendation: "Check syntax and remember that only JavaScript and JSX are parsed.",
      })
    );
  }

  for (const file of graph.metricsByFile.filter((item) => item.todoCount > 0)) {
    findings.push(
      createFinding({
        fileName: file.path,
        issueType: "todo-markers",
        severity: "low",
        description: `${file.path} contains ${file.todoCount} TODO, FIXME, or HACK comment marker(s).`,
        recommendation: "Review the markers and track any remaining work.",
      })
    );
  }

  if (metrics.duplicateCodeIndicators > 0) {
    findings.push(
      createFinding({
        fileName: "repository",
        issueType: "duplicate-code",
        severity: "low",
        description: `Found ${metrics.duplicateCodeIndicators} repeated source-line indicator(s); this is a text heuristic, not clone detection.`,
        recommendation: "Review repeated lines in context before considering extraction.",
      })
    );
  }

  if (!metrics.testIndicator.hasTests) {
    findings.push(
      createFinding({
        fileName: "repository",
        issueType: "tests-not-detected",
        severity: "low",
        description: "No likely JavaScript test files were detected. This does not measure test coverage.",
        recommendation: "Add tests for core behavior and edge cases.",
      })
    );
  }

  if (
    Number.isInteger(metrics.unusedDependencyCount) &&
    metrics.unusedDependencyCount > 0
  ) {
    findings.push(
      createFinding({
        fileName: "package.json",
        issueType: "unused-dependency",
        severity: "low",
        description: `The single detected package manifest declares ${metrics.unusedDependencyCount} package(s) not found in scanned imports.`,
        recommendation: "Review these packages manually; dynamic loading and configuration usage are not detected.",
      })
    );
  }

  const complexityScore = clampScore(
    100 -
      countAt(graph.metricsByFile, (file) => file.lines > LARGE_FILE_LINE_THRESHOLD) *
        8 -
      countAt(
        graph.metricsByFile,
        (file) => file.functions > HIGH_FUNCTION_COUNT_THRESHOLD
      ) *
        8
  );
  const dependencyScore = clampScore(
    100 -
      graph.circularDependencies.length * 20 -
      graph.unresolvedImports.length * 6 -
      highFanOutFiles.length * 4 -
      (Number.isInteger(metrics.unusedDependencyCount)
        ? metrics.unusedDependencyCount * 2
        : 0)
  );
  const maintainabilityScore = clampScore(
    100 - largeFiles.length * 12 - metrics.duplicateCodeIndicators * 8
  );
  const testScore = metrics.testIndicator.hasTests ? 100 : 40;
  const codeHygieneScore = clampScore(
    100 - metrics.parserErrors.length * 15 - metrics.totalTodos * 2
  );

  const dimensions = {
    complexity: { score: complexityScore, weight: HEALTH_WEIGHTS.complexity },
    dependencyHealth: {
      score: dependencyScore,
      weight: HEALTH_WEIGHTS.dependencyHealth,
    },
    maintainability: {
      score: maintainabilityScore,
      weight: HEALTH_WEIGHTS.maintainability,
    },
    testSignals: { score: testScore, weight: HEALTH_WEIGHTS.testSignals },
    codeHygiene: { score: codeHygieneScore, weight: HEALTH_WEIGHTS.codeHygiene },
  };

  const healthScore = clampScore(
    Object.values(dimensions).reduce(
      (total, dimension) =>
        total + (dimension.score * dimension.weight) / 100,
      0
    )
  );
  const codeQualityScore = clampScore(
    (complexityScore + maintainabilityScore + codeHygieneScore) / 3
  );

  const riskOverview = findings.reduce(
    (counts, finding) => {
      counts[finding.severity] += 1;
      return counts;
    },
    { high: 0, medium: 0, low: 0 }
  );

  return {
    findings,
    riskOverview,
    healthScore,
    codeQualityScore,
    scoreBreakdown: dimensions,
  };
};

module.exports = { assessRepository };
