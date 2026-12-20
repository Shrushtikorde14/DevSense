export type DashboardProject = {
  id: string;
  date: number;
  analysisId?: string;
};

export function selectDashboardProject<T extends DashboardProject>(
  projects: readonly T[],
): T | undefined;
