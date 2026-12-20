export function selectDashboardProject(projects) {
  let latestAnalysis;
  let newestProject;

  for (const project of projects) {
    if (!newestProject || project.date > newestProject.date) {
      newestProject = project;
    }
    if (project.analysisId && (!latestAnalysis || project.date > latestAnalysis.date)) {
      latestAnalysis = project;
    }
  }

  return latestAnalysis ?? newestProject;
}
