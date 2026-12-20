const { dependencyAnalysis } = require("./dependencyService");
const { scanRepository } = require("./repositoryScanner");
const { parseSourceFile } = require("./parserService");
const { computeRepositoryMetrics } = require("./metricsService");
const { assessRepository } = require("./riskService");

const analyzeRepository = async ({ rootDirectory, archiveName, projectId }) => {
  const { files, manifests } = await scanRepository(rootDirectory);
  const parsedByPath = new Map(
    files.map((file) => [file.path, parseSourceFile(file)])
  );
  const graph = dependencyAnalysis(files, parsedByPath);
  const metrics = computeRepositoryMetrics({
    files,
    parsedByPath,
    graph,
    manifests,
  });
  const assessment = assessRepository({ metrics, graph });

  const analysis = {
    projectId,
    source: { archiveName, uploadedAt: new Date() },
    totalFiles: metrics.totalFiles,
    totalLines: metrics.totalLines,
    totalImports: metrics.totalImports,
    totalExports: metrics.totalExports,
    totalDependencies: metrics.totalDependencies,
    codeQualityScore: assessment.codeQualityScore,
    healthScore: assessment.healthScore,
    riskOverview: assessment.riskOverview,
    testIndicator: metrics.testIndicator,
    largeFiles: metrics.largeFiles,
    duplicateCodeIndicators: metrics.duplicateCodeIndicators,
    circularDependencyCount: metrics.circularDependencyCount,
    unusedDependencyCount: metrics.unusedDependencyCount,
    metricsByFile: graph.metricsByFile,
    parserErrors: metrics.parserErrors,
    unresolvedImports: graph.unresolvedImports,
    externalDependencies: graph.externalDependencies,
    scoreBreakdown: assessment.scoreBreakdown,
  };

  return {
    analysis,
    graph: {
      projectId,
      nodes: graph.nodes,
      edges: graph.edges,
      circularDependencies: graph.circularDependencies,
    },
    findings: assessment.findings,
  };
};

module.exports = { analyzeRepository };
