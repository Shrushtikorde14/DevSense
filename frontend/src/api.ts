const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export type ApiUser = {
  id: string;
  name: string;
  email: string;
};

export type ApiProject = {
  _id: string;
  name: string;
  description: string;
  createdAt: string;
  uploadedAt?: string | null;
  uploadSizeBytes?: number | null;
  uploadStatus: "pending" | "uploaded" | "failed";
  analysisStatus: "pending" | "processing" | "completed" | "failed";
};

export type ApiAnalysisSummary = {
  _id: string;
  createdAt: string;
  totalFiles: number;
  totalLines: number;
  totalImports: number;
  totalDependencies: number;
  codeQualityScore: number | null;
  healthScore: number | null;
  riskOverview: { high: number; medium: number; low: number } | null;
  testIndicator: { testFiles: number; hasTests: boolean; coveragePercentage: number | null };
  scoreBreakdown?: Record<string, { score: number; weight: number; drivers?: string[] }>;
  externalDependencies: string[];
  metricsByFile: Array<{ path: string }>;
  parserErrors: Array<{ path: string; message: string }>;
};

export type ApiAnalysis = ApiAnalysisSummary & {
  projectId: string;
  totalExports: number;
  largeFiles: number;
  duplicateCodeIndicators: number;
  circularDependencyCount: number;
  unusedDependencyCount: number | null;
  metricsByFile: Array<{
    path: string;
    lines: number;
    imports: number;
    fanIn: number;
    fanOut: number;
    functions: number;
    todoCount: number;
    parseError: boolean;
  }>;
};

export type ApiGraph = {
  nodes: Array<{ id: string; fileName: string }>;
  edges: Array<{ source: string; target: string }>;
  circularDependencies: string[][];
  circularDependencyPaths?: string[][];
  circularEdges?: Array<{ source: string; target: string }>;
  totalNodes: number;
  totalEdges: number;
};

export type ApiReview = {
  _id: string;
  fileName: string;
  issueType: string;
  severity: "high" | "medium" | "low";
  description: string;
  recommendation: string;
  lineNumber?: number;
};

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData))
    headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      `Could not connect to DevSense API at ${API_BASE_URL}. Check that the backend is running.`,
      0,
    );
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) {
      window.dispatchEvent(new CustomEvent("devsense:unauthorized", { detail: token }));
    }
    throw new ApiError(
      typeof body.message === "string" ? body.message : `Request failed (${response.status})`,
      response.status,
    );
  }
  return body as T;
}

export const register = (input: { name: string; email: string; password: string }) =>
  request<{ user: ApiUser }>("/api/auth/register", undefined, {
    method: "POST",
    body: JSON.stringify(input),
  });

export const login = (input: { email: string; password: string }) =>
  request<{ token: string; user: ApiUser }>("/api/auth/login", undefined, {
    method: "POST",
    body: JSON.stringify(input),
  });

export const listProjects = (token: string) =>
  request<{ projects: ApiProject[] }>("/api/projects", token);

export const createProject = (token: string, input: { name: string; description?: string }) =>
  request<{ project: ApiProject }>("/api/projects", token, {
    method: "POST",
    body: JSON.stringify(input),
  });

export const deleteProject = (token: string, projectId: string) =>
  request<{ message: string }>(`/api/projects/${encodeURIComponent(projectId)}`, token, {
    method: "DELETE",
  });

export const listAnalyses = (token: string, projectId: string) =>
  request<{ analyses: ApiAnalysisSummary[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/analysis`,
    token,
  );

export const getAnalysis = (token: string, projectId: string, analysisId: string) =>
  request<{ analysis: ApiAnalysis }>(
    `/api/projects/${encodeURIComponent(projectId)}/analysis/${encodeURIComponent(analysisId)}`,
    token,
  );

export const getGraph = (token: string, projectId: string, analysisId: string) =>
  request<{ graph: ApiGraph }>(
    `/api/projects/${encodeURIComponent(projectId)}/dependencies?analysisId=${encodeURIComponent(analysisId)}`,
    token,
  );

export const getReviews = (token: string, projectId: string, analysisId: string) =>
  request<{ reviews: ApiReview[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/reviews?analysisId=${encodeURIComponent(analysisId)}`,
    token,
  );

export const uploadRepository = (token: string, projectId: string, file: File) => {
  const body = new FormData();
  body.append("file", file);
  return request<{ analysisId: string }>(
    `/api/projects/${encodeURIComponent(projectId)}/upload`,
    token,
    { method: "POST", body },
  );
};
