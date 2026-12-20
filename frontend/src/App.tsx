import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  createProject,
  deleteProject as deleteProjectRequest,
  getAnalysis,
  getGraph,
  getReviews,
  listAnalyses,
  listProjects,
  login as loginRequest,
  register as registerRequest,
  uploadRepository,
  type ApiAnalysis,
  type ApiAnalysisSummary,
  type ApiGraph,
  type ApiProject,
  type ApiReview,
  type ApiUser,
} from "./api";
import { selectDashboardProject } from "./dashboardSelection.mjs";

const paths = {
  logo: "m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16",
  dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  folder: "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  upload: "M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4",
  graph: "M8 5a3 3 0 1 0 0 .01M21 8a3 3 0 1 0 0 .01M15 19a3 3 0 1 0 0 .01M8 6l7 2m-9 0 5 8m5-5-3 5",
  clock: "M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-1v5l4 2",
  settings:
    "m10 3-.7 2.2-2 .9-2.2-.7-2 3.4 1.6 1.6v2.3l-1.6 1.6 2 3.4 2.2-.7 2 .9.7 2.2h4l.7-2.2 2-.9 2.2.7 2-3.4-1.6-1.6v-2.3l1.6-1.6-2-3.4-2.2.7-2-.9L14 3zM15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0z",
  chevron: "m9 18 6-6-6-6",
  down: "m6 9 6 6 6-6",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0zm-1 5 5 5",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  activity: "M2 12h4l3-7 5 14 3-7h5",
  shield: "M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10zm-3-10 2 2 4-4",
  file: "M6 3h8l4 4v14H6zm8 0v5h4M9 12h6m-6 4h6",
  layers: "m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5",
  trend: "M3 3v18h18M7 15l4-4 3 2 5-6m-4 0h4v4",
  flask: "M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "m6 6 12 12M18 6 6 18",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zm-9-1v5m0-8h.01",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0z",
  check: "m5 12 4 4L19 6",
  trash: "M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6",
  logout: "M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
  warning: "M12 3 2 20h20zM12 9v5m0 3h.01",
};
type IconName = keyof typeof paths;
function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={paths[name]} />
    </svg>
  );
}
const pages = [
  ["dashboard", "Dashboard", "dashboard"],
  ["projects", "Projects", "folder"],
  ["upload", "Upload Repository", "upload"],
  ["graph", "Dependency Graph", "graph"],
  ["history", "Analysis History", "clock"],
  ["settings", "Settings", "settings"],
] as const;
type Page = (typeof pages)[number][0] | "review" | "login" | "register" | "reset";
type Finding = {
  id?: string;
  file: string;
  type: string;
  severity: "High" | "Medium" | "Low";
  detail: string;
  suggestion: string;
  lineNumber?: number;
};
type Project = {
  id: string;
  name: string;
  date: number;
  size: number;
  files: string[];
  tests: number;
  packages: string[] | null;
  edges: [string, string][];
  findings: Finding[];
  cycles?: string[][];
  cyclePaths?: string[][];
  cycleEdges?: [string, string][];
  analysisId?: string;
  analysisStatus?: ApiProject["analysisStatus"];
  analysisHistory?: ApiAnalysisSummary[];
  restorationError?: string;
  graphUnavailable?: boolean;
  reviewsUnavailable?: boolean;
  qualityScore?: number | null;
  healthScore?: number | null;
  totalLines?: number;
  totalImports?: number;
  totalDependencies?: number;
  riskOverview?: { high: number; medium: number; low: number } | null;
  scoreBreakdown?: ApiAnalysis["scoreBreakdown"];
};
const surface = "rounded-2xl border border-line bg-white shadow-[0_2px_4px_#33202c04]";
const inputStyle =
  "min-h-11 w-full min-w-0 rounded-lg border border-line bg-white px-3.5 text-ink placeholder:text-muted";
const primary = "bg-primary text-[#251320] hover:bg-[#d48599]";
const secondary = "border border-line bg-white text-ink hover:bg-paper";
const actionStyle =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:bg-[#f0e9ec] disabled:text-muted";
function Button({
  children,
  onClick,
  icon,
  variant = "secondary",
  disabled,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  icon?: IconName;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`${actionStyle} ${variant === "primary" ? primary : secondary}`}
    >
      {icon && <Icon name={icon} size={17} />}
      {children}
    </button>
  );
}
function IconButton({
  icon,
  label,
  onClick,
  expanded,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      title={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink"
    >
      <Icon name={icon} size={19} />
    </button>
  );
}
function Mark() {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-[#251320]">
      <Icon name="logo" size={23} />
    </span>
  );
}
function Tile({ icon, className = "" }: { icon: IconName; className?: string }) {
  return (
    <span
      className={`grid size-10 shrink-0 place-items-center rounded-xl bg-[#fbe9ed] text-berry ${className}`}
    >
      <Icon name={icon} size={20} />
    </span>
  );
}
function Empty({
  icon,
  title,
  detail,
  children,
}: {
  icon: IconName;
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-36 flex-col items-center justify-center gap-2 px-4 py-5 text-center">
      <Tile icon={icon} />
      <p className="font-semibold">{title}</p>
      <p className="max-w-md text-muted">{detail}</p>
      {children && <div className="mt-1">{children}</div>}
    </div>
  );
}
function Section({
  title,
  detail,
  action,
  children,
  className = "",
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`${surface} min-w-0 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 pt-5">
        <div>
          <h2 className="text-base font-bold tracking-[-.015em]">{title}</h2>
          {detail && <p className="mt-1 text-sm text-muted">{detail}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
const levels = [
  ["High", "bg-[#b64855]", "bg-[#fce8ea] text-[#8e293a]"],
  ["Medium", "bg-[#a47123]", "bg-[#fff2d7] text-[#714c13]"],
  ["Low", "bg-[#47795f]", "bg-[#e7f3ec] text-[#345d49]"],
] as const;
function Badge({ children, severity }: { children: ReactNode; severity?: Finding["severity"] }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${levels.find((l) => l[0] === severity)?.[2] ?? "bg-[#f6e8ee] text-berry"}`}
    >
      {children}
    </span>
  );
}
function HeroArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 520 240"
      className="pointer-events-none absolute top-1/2 -right-9 hidden h-[255px] w-[500px] -translate-y-1/2 lg:block xl:right-0"
    >
      <defs>
        <pattern id="hero-grid" width="23" height="23" patternUnits="userSpaceOnUse">
          <path d="M23 0H0v23" fill="none" stroke="#e8b6bd" strokeWidth=".7" />
        </pattern>
        <linearGradient id="fade">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".35" stopColor="white" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
        <mask id="mask-hero">
          <rect width="520" height="240" fill="url(#fade)" />
        </mask>
      </defs>
      <g mask="url(#mask-hero)">
        <rect width="520" height="240" fill="url(#hero-grid)" />
        <circle cx="341" cy="121" r="105" fill="none" stroke="#e5b1bb" strokeDasharray="3 6" />
        <circle cx="341" cy="121" r="81" fill="none" stroke="#e5b1bb" />
        <path
          d="M42 157h94l42-48h87m99 14h64l31-38h61M208 44v24l30 25m112 66 38 35h90"
          fill="none"
          stroke="#c77b90"
          strokeWidth="1.4"
        />
        <g fill="#fff1e4" stroke="#bb7084" strokeWidth="1.4">
          <circle cx="136" cy="157" r="5" />
          <circle cx="208" cy="44" r="5" />
          <circle cx="459" cy="85" r="5" />
          <circle cx="478" cy="194" r="5" />
          <circle cx="429" cy="123" r="5" />
        </g>
        <rect x="239" y="62" width="157" height="111" rx="13" fill="#cb7087" opacity=".18" />
        <rect
          x="230"
          y="52"
          width="157"
          height="111"
          rx="13"
          fill="#fff7f3"
          stroke="#c7778d"
          strokeWidth="1.4"
        />
        <path d="M230 78h157" stroke="#e0a4b3" />
        <g fill="#cb7087">
          <circle cx="244" cy="65" r="2.7" />
          <circle cx="254" cy="65" r="2.7" />
          <circle cx="264" cy="65" r="2.7" />
        </g>
        <path
          d="m284 103-13 12 13 12m46-24 13 12-13 12m-16-32-13 40"
          stroke="#a9546d"
          strokeWidth="2.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="359" y="137" width="67" height="32" rx="8" fill="#edbeca" stroke="#c7778d" />
        <path
          d="M371 153h9l4-7 7 14 5-7h17"
          fill="none"
          stroke="#943d58"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
const dateText = (time: number) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(time);
const count = (n: number | undefined | null) => (n == null ? "—" : n.toLocaleString());
const MAX = 10 * 1024 * 1024;

function mapProject(
  project: ApiProject,
  analysis?: ApiAnalysisSummary,
  graph?: ApiGraph,
  reviews: ApiReview[] = [],
): Project {
  const parsedDate = Date.parse(analysis?.createdAt ?? project.uploadedAt ?? project.createdAt);
  return {
    id: project._id,
    name: project.name,
    date: Number.isFinite(parsedDate) ? parsedDate : 0,
    size: project.uploadSizeBytes ?? 0,
    files: analysis?.metricsByFile.map((file) => file.path) ?? [],
    tests: analysis?.testIndicator.testFiles ?? 0,
    packages: analysis?.externalDependencies ?? null,
    edges: graph?.edges.map((edge) => [edge.source, edge.target]) ?? [],
    cycles: graph?.circularDependencies ?? [],
    cyclePaths: graph?.circularDependencyPaths,
    cycleEdges: graph?.circularEdges?.map((edge) => [edge.source, edge.target] as [string, string]),
    findings: reviews.map((review) => ({
      id: review._id,
      file: review.fileName,
      type: review.issueType,
      severity: (review.severity[0].toUpperCase() +
        review.severity.slice(1)) as Finding["severity"],
      detail: review.description,
      suggestion: review.recommendation,
      lineNumber: review.lineNumber,
    })),
    analysisId: analysis?._id,
    analysisStatus: project.analysisStatus,
    qualityScore: analysis?.codeQualityScore,
    healthScore: analysis?.healthScore,
    totalLines: analysis?.totalLines,
    totalImports: analysis?.totalImports,
    totalDependencies: analysis?.totalDependencies,
    riskOverview: analysis?.riskOverview,
    scoreBreakdown: analysis?.scoreBreakdown,
  };
}

async function loadProject(project: ApiProject, token: string): Promise<Project> {
  const { analyses } = await listAnalyses(token, project._id);
  if (!analyses.length) return { ...mapProject(project), analysisHistory: [] };

  const orderedAnalyses = [...analyses].sort(
    (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
  );
  const latest: ApiAnalysisSummary = orderedAnalyses[0];
  const [analysisResult, graphResult, reviewsResult] = await Promise.allSettled([
    getAnalysis(token, project._id, latest._id),
    getGraph(token, project._id, latest._id),
    getReviews(token, project._id, latest._id),
  ]);
  const analysis = analysisResult.status === "fulfilled" ? analysisResult.value.analysis : latest;
  const graph = graphResult.status === "fulfilled" ? graphResult.value.graph : undefined;
  const reviews = reviewsResult.status === "fulfilled" ? reviewsResult.value.reviews : [];
  const failures = [analysisResult, graphResult, reviewsResult]
    .filter((result) => result.status === "rejected")
    .map((result) =>
      result.status === "rejected" && result.reason instanceof Error
        ? result.reason.message
        : "Analysis details are unavailable",
    );
  return {
    ...mapProject(project, analysis, graph, reviews),
    analysisHistory: orderedAnalyses,
    restorationError: failures.length ? failures.join("; ") : undefined,
    graphUnavailable: graphResult.status === "rejected",
    reviewsUnavailable: reviewsResult.status === "rejected",
  };
}

async function inspectZip(file: File): Promise<Project> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const text = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (
    end >= Math.max(0, buffer.byteLength - 65557) &&
    !(
      view.getUint32(end, true) === 0x06054b50 &&
      end + 22 + view.getUint16(end + 20, true) === buffer.byteLength
    )
  )
    end--;
  if (end < Math.max(0, buffer.byteLength - 65557))
    throw new Error("This archive is not a valid ZIP file.");
  const entries = view.getUint16(end + 10, true);
  if (entries > 12000 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true))
    throw new Error("Use a single ZIP archive with no more than 12,000 entries.");
  let cursor = view.getUint32(end + 16, true);
  const sources = new Map<
    string,
    { method: number; length: number; size: number; offset: number }
  >();
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50)
      throw new Error("The ZIP directory is damaged.");
    const length = view.getUint16(cursor + 28, true);
    if (cursor + 46 + length > end) throw new Error("The ZIP directory is damaged.");
    const name = text.decode(new Uint8Array(buffer, cursor + 46, length));
    if (
      !name.endsWith("/") &&
      !/(^|\/)(node_modules|dist|build|coverage|\.git|__MACOSX)(\/|$)/.test(name) &&
      !name.split("/").includes("..")
    ) {
      sources.set(name, {
        method: view.getUint16(cursor + 10, true),
        length: view.getUint32(cursor + 20, true),
        size: view.getUint32(cursor + 24, true),
        offset: view.getUint32(cursor + 42, true),
      });
    }
    cursor += 46 + length + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
  }
  const files = [...sources.keys()].filter((name) => /\.(?:[mc]?[jt]s|[jt]sx)$/i.test(name));
  if (!files.length) throw new Error("No JavaScript or TypeScript source files were found.");
  async function readEntry(name: string) {
    const entry = sources.get(name)!;
    if (
      entry.size > 262144 ||
      entry.offset + 30 > end ||
      view.getUint32(entry.offset, true) !== 0x04034b50
    )
      return "";
    const start =
      entry.offset +
      30 +
      view.getUint16(entry.offset + 26, true) +
      view.getUint16(entry.offset + 28, true);
    if (start + entry.length > end) return "";
    const bytes = new Uint8Array(buffer, start, entry.length);
    if (entry.method === 0) return text.decode(bytes);
    if (entry.method !== 8) return "";
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"))
      .getReader();
    let result = "",
      size = 0;
    const decoder = new TextDecoder();
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) return result + decoder.decode();
        size += part.value.length;
        if (size > 262144) {
          await reader.cancel();
          return "";
        }
        result += decoder.decode(part.value, { stream: true });
      }
    } catch {
      return "";
    }
  }
  const manifests = [...sources.keys()]
    .filter((name) => /(^|\/)package\.json$/.test(name))
    .sort((a, b) => a.split("/").length - b.split("/").length);
  let packages: string[] | null = null;
  let name = file.name.replace(/\.zip$/i, "");
  if (manifests[0]) {
    try {
      const manifest = JSON.parse(await readEntry(manifests[0]));
      packages = [
        ...new Set([
          ...Object.keys(manifest.dependencies ?? {}),
          ...Object.keys(manifest.devDependencies ?? {}),
        ]),
      ];
      if (typeof manifest.name === "string" && manifest.name.trim()) name = manifest.name.trim();
    } catch {
      /* No readable manifest. */
    }
  }
  const edges: [string, string][] = [];
  const findings: Finding[] = [];
  const subset = files.slice(0, 160);
  const sourceTexts: string[] = [];
  for (const source of subset) sourceTexts.push(await readEntry(source));
  subset.forEach((source, i) => {
    const code = sourceTexts[i].replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    const imports = /(?:\bfrom\s*|\b(?:require|import)\s*\(\s*|\bimport\s*)['"](\.[^'"\n]+)['"]/g;
    const links = new Set<string>();
    for (const match of code.matchAll(imports)) {
      const parts = source.split("/").slice(0, -1);
      for (const token of match[1].split("/")) {
        if (token === "..") parts.pop();
        else if (token !== "." && token !== "") parts.push(token);
      }
      const base = parts.join("/");
      const target = [
        base,
        ...[".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"].flatMap((ext) => [
          base + ext,
          `${base}/index${ext}`,
        ]),
      ].find((candidate) => sources.has(candidate) && /\.[mc]?[jt]sx?$/.test(candidate));
      if (target) links.add(target);
    }
    links.forEach((target) => edges.push([source, target]));
  });
  const bySource = new Map<string, string[]>();
  for (const [from, to] of edges) bySource.set(from, [...(bySource.get(from) ?? []), to]);
  for (const source of subset) {
    const frontier = [...(bySource.get(source) ?? [])];
    const seen = new Set<string>();
    while (frontier.length) {
      const next = frontier.pop()!;
      if (next === source) {
        findings.push({
          file: source,
          type: "Circular dependency",
          severity: "Medium",
          detail: "This file can reach itself through a chain of relative imports.",
          suggestion: "Move shared code into a separate module that both files can import.",
        });
        break;
      }
      if (!seen.has(next)) {
        seen.add(next);
        frontier.push(...(bySource.get(next) ?? []));
      }
    }
  }
  return {
    id: crypto.randomUUID(),
    date: Date.now(),
    name,
    size: file.size,
    files,
    tests: files.filter((f) => /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.[^.]+$/i.test(f))
      .length,
    packages,
    edges,
    findings,
  };
}

function Trend({
  period,
  setPeriod,
  projects,
}: {
  period: string;
  setPeriod: (value: string) => void;
  projects: Project[];
}) {
  const labels = Array.from({ length: 5 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - Math.round(((+period - 1) * (4 - i)) / 4));
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(day);
  });
  const cutoff = Date.now() - Number(period) * 24 * 60 * 60 * 1000;
  const scores = projects
    .flatMap((project) =>
      (project.analysisHistory ?? []).flatMap((analysis) => {
        const date = Date.parse(analysis.createdAt);
        const qualityScore = analysis.codeQualityScore;
        if (
          !Number.isFinite(date) ||
          date < cutoff ||
          typeof qualityScore !== "number" ||
          !Number.isFinite(qualityScore)
        ) {
          return [];
        }
        return [
          {
            id: `${project.id}-${analysis._id}`,
            name: project.name,
            date,
            qualityScore,
          },
        ];
      }),
    )
    .sort((left, right) => left.date - right.date);
  const points = scores
    .map((project, index) => {
      const x = scores.length === 1 ? 50 : 8 + (index * 84) / (scores.length - 1);
      return `${x},${100 - project.qualityScore}`;
    })
    .join(" ");
  return (
    <Section
      title="Code Quality Trend"
      detail="Track code quality across analyses."
      action={
        <select
          aria-label="Trend date range"
          className={`${inputStyle} w-auto`}
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          <option value="30">Last 30 days</option>
          <option value="7">Last 7 days</option>
          <option value="90">Last 90 days</option>
        </select>
      }
    >
      <div
        className="relative mx-5 mt-5 pb-5"
        role="img"
        aria-label={`Code quality over the last ${period} days. ${scores.length} analyses.`}
      >
        <div className="space-y-5">
          {["100", "75", "50", "25", "0"].map((tick) => (
            <div key={tick} className="flex h-4 items-center gap-3">
              <span className="w-7 shrink-0 text-right text-xs text-muted">{tick}</span>
              <span className="w-full border-t border-[#efe7ea]" />
            </div>
          ))}
        </div>
        {scores.length ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-10 top-0 h-[calc(100%-2.5rem)] w-[calc(100%-5rem)] overflow-visible"
          >
            <polyline
              points={points}
              fill="none"
              stroke="#a9546d"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            {scores.map((analysis, index) => {
              const x = scores.length === 1 ? 50 : 8 + (index * 84) / (scores.length - 1);
              const y = 100 - analysis.qualityScore;
              return (
                <circle key={analysis.id} cx={x} cy={y} r="2" fill="#a9546d">
                  <title>
                    {analysis.name}: {analysis.qualityScore}
                  </title>
                </circle>
              );
            })}
          </svg>
        ) : (
          <div className="pointer-events-none absolute inset-x-10 inset-y-5 grid place-content-center text-center">
            <div className="rounded-xl border border-line bg-white px-5 py-3 shadow-sm">
              <span className="mx-auto mb-1 grid w-fit text-berry">
                <Icon name="trend" size={20} />
              </span>
              <p className="font-semibold">No trend data yet</p>
              <p className="text-muted">Scored analyses will appear here.</p>
            </div>
          </div>
        )}
        <div className="ml-10 mt-2 flex justify-between gap-1 text-xs text-muted">
          {labels.map((label, i) => (
            <span key={i} className={i % 2 ? "hidden sm:inline" : ""}>
              {label}
            </span>
          ))}
        </div>
      </div>
    </Section>
  );
}
function Risks({ project }: { project?: Project }) {
  return (
    <Section
      title="Static Findings by Severity"
      detail="Severity labels describe analyzer findings; they are not security risk ratings."
    >
      <div className="space-y-3 px-5 py-4">
        {levels.map(([label, dot]) => {
          const key = label.toLowerCase() as "high" | "medium" | "low";
          const value = project?.analysisId
            ? (project.riskOverview?.[key] ??
              project.findings.filter((f) => f.severity === label).length)
            : null;
          return (
            <div
              key={label}
              className="flex min-h-10 items-center gap-3 rounded-lg border border-line px-3"
            >
              <span className={`size-2 rounded-full ${dot}`} />
              <span>{label} Risk</span>
              <span className="ml-auto font-semibold">{count(value)}</span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
function Tests({ project }: { project?: Project }) {
  return (
    <Section
      title="Test Indicator"
      detail="Static filename heuristic; execution and coverage are not measured."
      className="h-full"
    >
      <div className="flex items-center gap-3 px-5 py-4">
        <Tile icon="flask" />
        <div>
          <p className="font-semibold">
            {project
              ? `${project.tests} test ${project.tests === 1 ? "file" : "files"} detected`
              : "Awaiting a scan"}
          </p>
          <p className="mt-0.5 text-muted">
            {project
              ? project.tests
                ? "Likely test files detected"
                : "No test files detected"
              : "No test data available"}
          </p>
        </div>
      </div>
    </Section>
  );
}
function PageTitle({
  label,
  title,
  detail,
  action,
}: {
  label: string;
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="mb-2 text-xs font-bold tracking-[.15em] text-berry uppercase">{label}</p>
        <h1 className="text-3xl font-bold tracking-[-.045em] sm:text-4xl">{title}</h1>
        <p className="mt-2 text-muted">{detail}</p>
      </div>
      {action}
    </div>
  );
}
function ProjectTable({
  projects,
  open,
  remove,
  upload,
}: {
  projects: Project[];
  open: (id: string) => void;
  remove?: (project: Project) => void;
  upload: () => void;
}) {
  return (
    <div className="mt-4">
      <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,.85fr)_minmax(0,1fr)] gap-3 border-y border-line bg-paper/70 px-5 py-2.5 font-medium text-muted md:grid">
        <span>Project name</span>
        <span>Last analysed</span>
        <span>Status</span>
        <span className="text-right">Actions</span>
      </div>
      {!projects.length ? (
        <Empty
          icon="folder"
          title="No projects yet"
          detail="Upload a repository to start tracking its engineering health."
        >
          <Button icon="upload" onClick={upload}>
            Upload repository
          </Button>
        </Empty>
      ) : (
        projects.map((project) => (
          <div
            key={project.id}
            className="grid gap-2 border-b border-line px-5 py-3 last:border-0 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,.85fr)_minmax(0,1fr)] md:items-center md:gap-3"
          >
            <div className="min-w-0">
              <p className="font-semibold break-all">{project.name}</p>
              <p className="text-muted">{project.files.length} source files · ZIP archive</p>
            </div>
            <span className="text-muted">{dateText(project.date)}</span>
            <div>
              <Badge>
                {project.analysisStatus === "completed"
                  ? "Analysed"
                  : project.analysisStatus === "failed"
                    ? "Failed"
                    : project.analysisStatus === "processing"
                      ? "Processing"
                      : "Not analysed"}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1 md:justify-end">
              <button
                className="min-h-11 rounded-md px-2 text-left font-semibold text-berry hover:bg-paper"
                onClick={() => open(project.id)}
              >
                View analysis
              </button>
              {remove && (
                <IconButton
                  icon="trash"
                  label={`Delete ${project.name}`}
                  onClick={() => remove(project)}
                />
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
function AnalysisHistory({
  projects,
  open,
  upload,
}: {
  projects: Project[];
  open: (id: string, analysisId?: string) => void;
  upload: () => void;
}) {
  const entries = projects
    .flatMap((project) =>
      (project.analysisHistory ?? []).map((analysis) => ({ project, analysis })),
    )
    .sort(
      (left, right) => Date.parse(right.analysis.createdAt) - Date.parse(left.analysis.createdAt),
    );

  return (
    <>
      <PageTitle
        label="Manage"
        title="Analysis History"
        detail="Review saved analysis snapshots across your repositories."
        action={
          <Button variant="primary" icon="plus" onClick={upload}>
            Analyse New Repository
          </Button>
        }
      />
      <Section title="Saved analyses" detail={`${entries.length} analyses`}>
        {!entries.length ? (
          <Empty
            icon="clock"
            title="No analyses yet"
            detail="Completed repository analyses will appear here."
          >
            <Button icon="upload" onClick={upload}>
              Upload repository
            </Button>
          </Empty>
        ) : (
          <div className="mt-4">
            <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,.7fr)_minmax(0,.7fr)_minmax(0,.8fr)] gap-3 border-y border-line bg-paper/70 px-5 py-2.5 font-medium text-muted md:grid">
              <span>Project</span>
              <span>Analysed</span>
              <span>Files</span>
              <span>Quality</span>
              <span className="text-right">Actions</span>
            </div>
            {entries.map(({ project, analysis }) => (
              <div
                key={`${project.id}-${analysis._id}`}
                className="grid gap-2 border-b border-line px-5 py-3 last:border-0 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,.7fr)_minmax(0,.7fr)_minmax(0,.8fr)] md:items-center md:gap-3"
              >
                <p className="font-semibold break-all">{project.name}</p>
                <span className="text-muted">{dateText(Date.parse(analysis.createdAt))}</span>
                <span>{count(analysis.totalFiles)}</span>
                <span>{count(analysis.codeQualityScore)} / 100</span>
                <div className="md:text-right">
                  <button
                    className="min-h-11 rounded-md px-2 text-left font-semibold text-berry hover:bg-paper"
                    onClick={() => open(project.id, analysis._id)}
                  >
                    Open project
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function Upload({
  add,
  navigate,
}: {
  add: (file: File, projectName: string) => Promise<void>;
  navigate: (page: Page) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [projectName, setProjectName] = useState("");
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  function choose(value?: File) {
    if (!value || busy) return;
    setCompleted(false);
    setFile(undefined);
    if (!/\.zip$/i.test(value.name) || value.size > MAX || value.size === 0) {
      setError("Choose a non-empty ZIP archive no larger than 10 MB.");
      return;
    }
    setError("");
    setFile(value);
  }
  async function start() {
    if (!file || busy) return;
    setError("");
    setBusy(true);
    try {
      await add(file, projectName.trim() || file.name.replace(/\.zip$/i, ""));
      setCompleted(true);
      setFile(undefined);
    } catch (err) {
      setError(
        err instanceof RangeError
          ? "The archive could not be read."
          : (err as Error).message || "The scan could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        label="Repository intake"
        title="Upload Your Repository"
        detail="Select a ZIP archive containing a JavaScript or JSX project."
      />
      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Section title="Repository archive" detail="Select one ZIP file to begin.">
          <div className="p-5">
            <label className="mb-4 grid gap-1.5 font-medium">
              Project name
              <input
                className={inputStyle}
                value={projectName}
                maxLength={100}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="My repository"
              />
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                choose(e.dataTransfer.files[0]);
              }}
              className={`flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-6 text-center ${drag ? "border-berry bg-blush" : "border-[#d5a4b1] bg-[#fff8f9]"}`}
            >
              <Tile icon="upload" className="size-12" />
              <p className="text-base font-bold">Drag and drop your ZIP file here</p>
              <Button icon="folder" disabled={busy} onClick={() => picker.current?.click()}>
                Browse Files
              </Button>
              <p className="text-muted">ZIP archives only · 10 MB max</p>
              <input
                aria-label="Select ZIP archive"
                type="file"
                className="hidden"
                ref={picker}
                accept=".zip,application/zip"
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            {file && (
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-line p-3">
                <Tile icon="file" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold break-all">{file.name}</p>
                  <p className="text-muted">
                    {(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KB
                    · Ready to scan
                  </p>
                </div>
                {!busy && (
                  <IconButton
                    icon="close"
                    label="Remove archive"
                    onClick={() => setFile(undefined)}
                  />
                )}
              </div>
            )}
            {busy && (
              <div className="mt-4" role="status">
                <p className="mb-2">Uploading and analysing repository…</p>
                <progress className="w-full accent-berry" aria-label="Analysis progress" />
              </div>
            )}
            {error && (
              <p className="mt-4 rounded-lg bg-[#fce8ea] p-3 text-[#8e293a]" role="alert">
                {error}
              </p>
            )}
            {completed && (
              <p className="mt-4 rounded-lg bg-[#e7f3ec] p-3 text-[#345d49]" role="status">
                Repository analysis complete.{" "}
                <button
                  className="min-h-11 rounded font-semibold underline"
                  onClick={() => navigate("review")}
                >
                  View results
                </button>
              </p>
            )}
            <div className="mt-5 flex justify-end">
              <Button
                variant="primary"
                icon="arrow"
                disabled={!file || busy || !(projectName.trim() || file?.name)}
                onClick={start}
              >
                {busy ? "Analysing…" : "Start Analysis"}
              </Button>
            </div>
          </div>
        </Section>
        <Section title="Before you upload">
          <div className="space-y-4 p-5 text-muted">
            <p>
              Include your JavaScript/JSX source files and{" "}
              <code className="text-berry">package.json</code>. Leave out{" "}
              <code className="text-berry">node_modules</code>, build output and secrets.
            </p>
            <p>
              DevSense securely extracts the archive on the backend, calculates source metrics,
              resolves imports, and records findings and a dependency graph.
            </p>
            <div className="flex gap-3 rounded-xl bg-cream p-4 text-ink">
              <Icon name="info" />
              <p>
                Archives are sent to the configured DevSense backend for analysis. Uploads are
                limited to 10 MB.
              </p>
            </div>
          </div>
        </Section>
      </div>
    </>
  );
}

function Graph({
  projects,
  project,
  select,
  upload,
}: {
  projects: Project[];
  project?: Project;
  select: (id: string) => void;
  upload: () => void;
}) {
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState("");
  const files = project?.files ?? [];
  const matches = files.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase()));
  const focus = project?.graphUnavailable
    ? undefined
    : files.includes(selected)
      ? selected
      : matches[0];
  const adjacent = focus
    ? (project?.edges
        .filter(([source, target]) => source === focus || target === focus)
        .map(([source, target]) => (source === focus ? target : source)) ?? [])
    : [];
  const nodes = focus
    ? [focus, ...new Set([...adjacent, ...matches].filter((f) => f !== focus))].slice(0, 9)
    : [];
  const placement = (i: number) =>
    i === 0
      ? [50, 50]
      : [
          50 + 33 * Math.cos(((i - 1) / Math.max(1, nodes.length - 1)) * Math.PI * 2),
          50 + 34 * Math.sin(((i - 1) / Math.max(1, nodes.length - 1)) * Math.PI * 2),
        ];
  const cycleComponents = project?.cycles ?? [];
  const cycleNodes = new Set(cycleComponents.flat());
  const cycleEdges =
    project?.cycleEdges ??
    project?.edges.filter(([source, target]) =>
      cycleComponents.some((component) => component.includes(source) && component.includes(target)),
    ) ??
    [];
  const cycleEdgeKeys = new Set(
    cycleEdges.map(([source, target]) => JSON.stringify([source, target])),
  );
  const cyclePaths = project?.cyclePaths ?? [];
  const connections =
    project?.edges.filter(([a, b]) => nodes.includes(a) && nodes.includes(b)) ?? [];
  return (
    <>
      <PageTitle
        label="Explore"
        title="Dependency Graph"
        detail="Explore how source files connect and where imports form cycles."
      />
      <div className="mb-5 flex flex-wrap gap-3">
        <select
          className={`${inputStyle} sm:w-64`}
          aria-label="Project"
          value={project?.id ?? ""}
          onChange={(e) => {
            select(e.target.value);
            setSelected("");
            setQuery("");
            setZoom(1);
          }}
        >
          <option value="" disabled>
            Select a project
          </option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Search files"
          placeholder="Search files…"
          className={`${inputStyle} sm:w-64`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected("");
          }}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)]">
        <Section
          title="Source file map"
          detail="Select a node to explore its direct imports."
          action={
            <div className="flex items-center">
              <IconButton
                icon="minus"
                label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.65, z - 0.15))}
              />
              <span aria-live="polite">{Math.round(zoom * 100)}%</span>
              <IconButton
                icon="plus"
                label="Zoom in"
                onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}
              />
              <IconButton icon="clock" label="Reset zoom" onClick={() => setZoom(1)} />
            </div>
          }
        >
          <div className="relative mx-4 mt-4 grid min-h-[355px] overflow-auto rounded-xl border border-line bg-[#fffbfc] bg-[radial-gradient(#e6c7d0_1px,transparent_1px)] [background-size:17px_17px]">
            {!nodes.length || project?.graphUnavailable ? (
              <Empty
                icon={project?.graphUnavailable ? "warning" : "graph"}
                title={
                  project?.graphUnavailable
                    ? "Graph data unavailable"
                    : project
                      ? "No matching files"
                      : "No graph yet"
                }
                detail={
                  project?.graphUnavailable
                    ? "This analysis summary was restored, but its dependency graph could not be loaded."
                    : project
                      ? "Try a different file name."
                      : "Scan a repository to see how its files are connected."
                }
              >
                {!project && (
                  <Button icon="upload" onClick={upload}>
                    Upload repository
                  </Button>
                )}
              </Empty>
            ) : (
              <div
                className="relative min-h-[355px] min-w-[320px]"
                style={{
                  width: `${Math.max(100, zoom * 100)}%`,
                  height: `${355 * Math.max(1, zoom)}px`,
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{ transform: `scale(${Math.min(1, zoom)})` }}
                >
                  <svg aria-hidden="true" className="absolute inset-0 size-full">
                    <defs>
                      <marker
                        id="import-arrow"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0 0 6 3 0 6Z" fill="#a65a70" />
                      </marker>
                    </defs>
                    {connections.map(([a, b]) => {
                      const [aX, aY] = placement(nodes.indexOf(a));
                      const [bX, bY] = placement(nodes.indexOf(b));
                      const cycle = cycleEdgeKeys.has(JSON.stringify([a, b]));
                      return (
                        <line
                          key={`${a}:${b}`}
                          x1={`${aX}%`}
                          y1={`${aY}%`}
                          x2={`${aX + (bX - aX) * 0.77}%`}
                          y2={`${aY + (bY - aY) * 0.77}%`}
                          stroke={cycle ? "#b64855" : "#a65a70"}
                          strokeWidth="1.6"
                          strokeDasharray={cycle ? "5 4" : undefined}
                          markerEnd="url(#import-arrow)"
                        />
                      );
                    })}
                  </svg>
                  {nodes.map((node, i) => {
                    const [x, y] = placement(i);
                    return (
                      <button
                        type="button"
                        key={node}
                        title={node}
                        aria-label={node}
                        aria-pressed={node === focus}
                        onClick={() => setSelected(node)}
                        style={{ left: `${x}%`, top: `${y}%` }}
                        className={`absolute z-10 min-h-11 max-w-24 -translate-x-1/2 -translate-y-1/2 truncate rounded-lg border px-2 font-medium shadow-sm sm:max-w-36 ${node === focus ? "border-berry bg-blush" : cycleNodes.has(node) ? "border-[#b64855] bg-[#fce8ea]" : "border-[#d4a0b0] bg-white"}`}
                      >
                        {node.split("/").at(-1)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-4 px-5 py-4 text-muted">
            <span className="flex items-center gap-2">
              <span className="w-5 border-t-2 border-primary" />
              Relative import
            </span>
            <span className="flex items-center gap-2">
              <span className="w-5 border-t-2 border-dashed border-[#b64855]" />
              Edge participates in a cycle
            </span>
          </div>
        </Section>
        <div className="grid content-start gap-5">
          <Section title="Selected file">
            <div className="p-5">
              {focus ? (
                <>
                  <p className="break-all font-semibold">{focus}</p>
                  <p className="mt-2 text-muted">
                    {project?.edges.filter((e) => e[0] === focus).length ?? 0} resolved outgoing
                    imports
                  </p>
                  <p className="mt-2 text-muted">
                    Shows up to nine files at a time. Search to locate a specific file.
                  </p>
                </>
              ) : (
                <p className="text-muted">File details appear here when you select a node.</p>
              )}
            </div>
          </Section>
          <Section
            title="Circular dependencies"
            detail="One verified cycle path per strongly connected component; all cycle-forming edges are highlighted."
          >
            {!project ? (
              <p className="p-5 text-muted">Run a scan to check for circular imports.</p>
            ) : project.graphUnavailable ? (
              <p className="p-5 text-muted">
                Cycle details are unavailable because this analysis graph could not be loaded.
              </p>
            ) : cycleComponents.length ? (
              cyclePaths.length ? (
                <ol className="space-y-3 p-5">
                  {cyclePaths.map((cycle, index) => (
                    <li key={`${index}:${cycle.join("\0")}`} className="flex gap-3">
                      <Tile icon="warning" />
                      <p className="break-all text-sm text-muted">{cycle.join(" → ")}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="p-5 text-muted">
                  {cycleComponents.length} cyclic component(s) were recorded, but this saved graph
                  predates verified cycle paths. Re-analyse the repository to display them.
                </p>
              )
            ) : (
              <p className="p-5 text-muted">No circular imports were detected.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

function Review({ project, upload }: { project?: Project; upload: () => void }) {
  const [severity, setSeverity] = useState("All");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const issueTypes = [...new Set(project?.findings.map((finding) => finding.type) ?? [])];
  const findings =
    project?.findings.filter(
      (f) =>
        (severity === "All" || f.severity === severity) &&
        (!kind || f.type === kind) &&
        f.file.toLowerCase().includes(query.toLowerCase()),
    ) ?? [];
  return (
    <>
      <PageTitle
        label="Analysis review"
        title={project?.name ?? "Analysis Review"}
        detail={
          project?.analysisId
            ? project.reviewsUnavailable
              ? `Analysed ${dateText(project.date)} · findings unavailable`
              : `Analysed ${dateText(project.date)} · ${project.findings.length} findings`
            : "Inspect findings and recommendations after scanning a project."
        }
        action={
          <Button icon="upload" onClick={upload}>
            Analyse New Repository
          </Button>
        }
      />
      <Section title="Findings" detail="Filter by severity, issue type, or file name.">
        <div className="flex flex-wrap gap-2 px-5 pt-4" aria-label="Severity filters">
          {["All", ...levels.map((l) => l[0])].map((label) => (
            <button
              key={label}
              aria-pressed={severity === label}
              className={`min-h-11 rounded-lg border px-4 font-semibold ${severity === label ? "border-primary bg-blush text-berry" : "border-line hover:bg-paper"}`}
              onClick={() => setSeverity(label)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3 p-5">
          <select
            aria-label="Issue type"
            className={`${inputStyle} sm:w-60`}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">All issue types</option>
            {issueTypes.map((issueType) => (
              <option key={issueType} value={issueType}>
                {issueType}
              </option>
            ))}
          </select>
          <input
            aria-label="Search by file name"
            className={`${inputStyle} sm:w-72`}
            placeholder="Search by file name…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {findings.length ? (
          <div className="grid gap-3 px-5 pb-5">
            {findings.map((f, index) => (
              <article
                key={f.id ?? `${f.file}-${f.type}-${index}`}
                className="rounded-xl border border-line p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge severity={f.severity}>{f.severity}</Badge>
                  <span className="text-muted">
                    {f.type}
                    {f.lineNumber ? ` · line ${f.lineNumber}` : ""}
                  </span>
                </div>
                <h3 className="mt-2 font-semibold break-all">{f.file}</h3>
                <p className="mt-2">{f.detail}</p>
                <p className="mt-2 text-muted">
                  <strong>Recommendation:</strong> {f.suggestion}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <Empty
            icon={project?.reviewsUnavailable ? "warning" : "shield"}
            title={
              project?.reviewsUnavailable
                ? "Findings unavailable"
                : !project?.analysisId
                  ? "No analysis available"
                  : "No matching findings"
            }
            detail={
              project?.reviewsUnavailable
                ? "The analysis summary loaded, but its findings could not be retrieved."
                : !project?.analysisId
                  ? "Scan a repository to see findings here."
                  : "No findings match these filters in this analysis."
            }
          />
        )}
      </Section>
    </>
  );
}
type Profile = { name: string; email: string; notices: boolean };
const readStoredProfile = (): Profile => {
  try {
    const stored = JSON.parse(localStorage.getItem("devsense.profile") || "{}");
    return {
      name: typeof stored.name === "string" ? stored.name : "DevSense user",
      email: typeof stored.email === "string" ? stored.email : "",
      notices: stored.notices !== false,
    };
  } catch {
    return { name: "DevSense user", email: "", notices: true };
  }
};
function Field({
  label,
  type = "text",
  name,
  placeholder,
  defaultValue,
  minLength,
}: {
  label: string;
  type?: string;
  name: string;
  placeholder?: string;
  defaultValue?: string;
  minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="grid gap-1.5 font-medium">
      {label}
      <span className="relative">
        <input
          name={name}
          type={show ? "text" : type}
          required
          minLength={minLength}
          placeholder={placeholder}
          defaultValue={defaultValue}
          autoComplete={
            name === "email"
              ? "email"
              : name === "name"
                ? "name"
                : name === "password"
                  ? "current-password"
                  : type === "password"
                    ? "new-password"
                    : undefined
          }
          className={`${inputStyle} font-normal ${type === "password" ? "pr-12" : ""}`}
        />
        {type === "password" && (
          <button
            type="button"
            aria-label={`${show ? "Hide" : "Show"} ${label.toLowerCase()}`}
            aria-pressed={show}
            onClick={() => setShow(!show)}
            className="absolute top-0 right-0 grid size-11 place-items-center rounded-lg text-muted"
          >
            <Icon name="eye" size={18} />
          </button>
        )}
      </span>
    </label>
  );
}
function Auth({
  page,
  navigate,
  profile,
  update,
  onAuthenticate,
}: {
  page: Page;
  navigate: (page: Page) => void;
  profile: Profile;
  update: (profile: Profile) => void;
  onAuthenticate: (token: string, user: ApiUser) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const registration = page === "register",
    reset = page === "reset";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (reset) {
      setMessage("Password recovery is not available yet. Please contact your administrator.");
      return;
    }
    if (registration && data.get("new-password") !== data.get("confirm")) {
      setMessage("The passwords do not match.");
      return;
    }
    const email = String(data.get("email") || "").trim();
    const password = String(data.get(registration ? "new-password" : "password") || "");
    setBusy(true);
    setMessage("");
    try {
      if (registration) {
        await registerRequest({ name: String(data.get("name") || "").trim(), email, password });
      }
      const session = await loginRequest({ email, password });
      update({ ...profile, name: session.user.name, email: session.user.email });
      onAuthenticate(session.token, session.user);
      navigate("dashboard");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh bg-paper lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col items-center justify-center p-5 sm:p-10">
        <div className={`${surface} w-full max-w-md p-6 sm:p-9`}>
          <div className="mb-6 flex items-center gap-3">
            <Mark />
            <span className="text-xl font-bold">DevSense</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            {registration ? "Create your account" : reset ? "Reset your password" : "Welcome back"}
          </h1>
          <p className="mt-2 text-muted">
            {registration
              ? "Start exploring your engineering workspace."
              : reset
                ? "Enter the email address associated with your account."
                : "Sign in to your engineering workspace."}
          </p>
          <form className="mt-6 grid gap-4" onSubmit={submit}>
            {registration && <Field label="Full name" name="name" placeholder="Alex Morgan" />}
            {<Field label="Email" name="email" type="email" placeholder="you@company.com" />}
            {!reset && (
              <Field
                label="Password"
                name={registration ? "new-password" : "password"}
                type="password"
                minLength={registration ? 8 : undefined}
              />
            )}
            {registration && (
              <Field label="Confirm password" name="confirm" type="password" minLength={8} />
            )}
            {!reset && !registration && (
              <div className="flex justify-end">
                <button
                  type="button"
                  className="min-h-11 font-semibold text-berry"
                  onClick={() => navigate("reset")}
                >
                  Forgot password?
                </button>
              </div>
            )}
            {message && (
              <p role="alert" className="rounded-lg bg-[#fce8ea] p-3 text-[#8e293a]">
                {message}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : registration
                  ? "Create account"
                  : reset
                    ? "Request reset link"
                    : "Sign in"}
            </Button>
          </form>
          <p className="mt-3 text-muted">
            {!reset && (registration ? "Already have an account? " : "New to DevSense? ")}
            <button
              className="min-h-11 font-semibold text-berry"
              onClick={() => navigate(registration || reset ? "login" : "register")}
            >
              {registration || reset ? "Back to sign in" : "Create an account"}
            </button>
          </p>
          <p className="mt-3 border-t border-line pt-3 text-muted">
            Your account is securely authenticated by the DevSense backend. Passwords are never
            stored in this browser.
          </p>
        </div>
      </div>
      <div className="relative hidden flex-col justify-end overflow-hidden bg-cream p-14 lg:flex">
        <div className="relative min-h-64">
          <HeroArt />
        </div>
        <p className="text-sm font-bold tracking-[.16em] text-berry uppercase">
          Engineering workspace
        </p>
        <p className="mt-3 max-w-lg text-5xl leading-[1.08] font-bold tracking-[-.05em]">
          A clearer view of your codebase.
        </p>
        <p className="mt-5 max-w-sm text-base text-muted">
          Explore dependencies, review findings, and see what your repository contains.
        </p>
      </div>
    </main>
  );
}
function Settings({
  profile,
  update,
  logout,
  notify,
}: {
  profile: Profile;
  update: (profile: Profile) => void;
  logout: () => void;
  notify: (text: string) => void;
}) {
  return (
    <>
      <PageTitle
        label="Workspace"
        title="Settings"
        detail="Manage your profile and preferences for this preview."
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Profile information" detail="Changes stay in this session.">
          <form
            className="grid gap-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              update({
                ...profile,
                name: String(data.get("name")).trim() || profile.name,
                email: String(data.get("email")),
              });
              notify("Your preview profile was updated.");
            }}
          >
            <Field label="Full name" name="name" defaultValue={profile.name} />
            <Field label="Email" name="email" type="email" defaultValue={profile.email} />
            <div>
              <Button variant="primary" type="submit">
                Save profile
              </Button>
            </div>
          </form>
        </Section>
        <div className="grid gap-5">
          <Section title="Account preferences">
            <label className="flex min-h-11 items-center gap-3 p-5">
              <input
                type="checkbox"
                checked={profile.notices}
                onChange={(e) => update({ ...profile, notices: e.target.checked })}
                className="size-4 accent-berry"
              />{" "}
              Show scan updates in Notifications
            </label>
          </Section>
          <Section title="Password and session">
            <div className="space-y-3 p-5">
              <p className="text-muted">
                Password changes require a connected authentication service.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button disabled>Change password</Button>
                <Button icon="logout" onClick={logout}>
                  Sign out
                </Button>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}

function Confirm({ name, cancel, yes }: { name: string; cancel: () => void; yes: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      className={`${surface} fixed inset-0 m-auto w-[min(92vw,28rem)] p-6 text-ink backdrop:bg-plum/55`}
      onCancel={cancel}
    >
      <Tile icon="trash" />
      <h2 id="delete-title" className="mt-3 text-xl font-bold">
        Delete project?
      </h2>
      <p className="mt-2 break-words text-muted">
        “{name}” and its scan results will be removed from this session.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <button autoFocus onClick={cancel} className={`${actionStyle} ${secondary}`}>
          Cancel
        </button>
        <Button variant="primary" onClick={yes}>
          Delete project
        </Button>
      </div>
    </dialog>
  );
}
const validPage = () => {
  const hash = window.location.hash.slice(1);
  return (
    [...pages.map((p) => p[0]), "review", "login", "register", "reset"].includes(hash)
      ? hash
      : "dashboard"
  ) as Page;
};
export default function App() {
  const [page, setPage] = useState<Page>(validPage);
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState("");
  const [analysisView, setAnalysisView] = useState<Project>();
  const [token, setToken] = useState(() => localStorage.getItem("devsense.token") || "");
  const [authStatus, setAuthStatus] = useState<
    "initializing" | "authenticated" | "unauthenticated" | "unavailable"
  >("initializing");
  const [sessionError, setSessionError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [profile, setProfile] = useState<Profile>(readStoredProfile);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [popup, setPopup] = useState<"profile" | "notifications" | null>(null);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [remove, setRemove] = useState<Project>();
  const [toast, setToast] = useState("");
  const [period, setPeriod] = useState("30");
  const main = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const latest = selectDashboardProject(projects);
  const selected = analysisView ?? projects.find((p) => p.id === active) ?? latest;
  const title = pages.find((p) => p[0] === page)?.[1] ?? "Analysis Review";
  const initials =
    profile.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "DS";
  const auth = ["login", "register", "reset"].includes(page);
  useEffect(() => {
    localStorage.setItem("devsense.profile", JSON.stringify(profile));
  }, [profile]);
  useEffect(() => {
    const expireSession = (event: Event) => {
      const rejectedToken = (event as CustomEvent<string>).detail;
      if (!rejectedToken || rejectedToken !== token) return;

      localStorage.removeItem("devsense.token");
      setToken("");
      setProjects([]);
      setActive("");
      setAnalysisView(undefined);
      setAuthStatus("unauthenticated");
      setSessionError("");
      setToast("Your session has expired. Please sign in again.");
      navigate("login");
    };
    window.addEventListener("devsense:unauthorized", expireSession);
    return () => window.removeEventListener("devsense:unauthorized", expireSession);
  }, [token]);
  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setProjects([]);
      setLoadingProjects(false);
      setAuthStatus("unauthenticated");
      return () => {
        cancelled = true;
      };
    }

    setAuthStatus("initializing");
    setSessionError("");
    setLoadingProjects(true);
    async function restoreSession() {
      try {
        const { projects: records } = await listProjects(token);
        if (cancelled) return;

        setAuthStatus("authenticated");
        setProjects(records.map((project) => mapProject(project)));
        if (!records.some((project) => project._id === active)) {
          setActive(records[0]?._id ?? "");
        }

        const results = await Promise.allSettled(
          records.map((project) => loadProject(project, token)),
        );
        if (cancelled || localStorage.getItem("devsense.token") !== token) return;

        let failedProjects = 0;
        const restoredProjects = results.map((result, index) => {
          if (result.status === "fulfilled") {
            if (result.value.restorationError) failedProjects += 1;
            return result.value;
          }
          failedProjects += 1;
          return mapProject(records[index]);
        });
        setProjects(restoredProjects);
        if (failedProjects) {
          const failure = results.find(
            (result) =>
              result.status === "rejected" ||
              (result.status === "fulfilled" && result.value.restorationError),
          );
          const reason =
            failure?.status === "rejected"
              ? failure.reason instanceof Error
                ? ` ${failure.reason.message}`
                : ""
              : failure?.status === "fulfilled"
                ? ` ${failure.value.restorationError}`
                : "";
          setToast(
            `${failedProjects} project${failedProjects === 1 ? "" : "s"} could not fully restore analysis details.${reason}`,
          );
        }
      } catch (error) {
        if (cancelled || (error instanceof ApiError && error.status === 401)) return;
        const message =
          error instanceof Error ? error.message : "Could not validate the saved session.";
        setSessionError(message);
        setAuthStatus("unavailable");
      } finally {
        if (!cancelled) setLoadingProjects(false);
      }
    }

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, [token, restoreAttempt]);
  useEffect(() => {
    const change = () => {
      setPage(validPage());
      setPopup(null);
      setDrawer(false);
    };
    const keys = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        searchRef.current?.offsetWidth
      ) {
        e.preventDefault();
        searchRef.current.focus();
      }
      if (e.key === "Escape") {
        setPopup(null);
        setSearchOpen(false);
        setDrawer(false);
      }
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (authStatus === "initializing" || authStatus === "unavailable") return;
    if (!token && !auth) navigate("login");
    else if (token && auth) navigate("dashboard");
  }, [authStatus, token, page]);
  useEffect(() => {
    if (drawer && drawerRef.current && !drawerRef.current.open) drawerRef.current.showModal();
    else if (!drawer && drawerRef.current?.open) drawerRef.current.close();
  }, [drawer]);
  function navigate(next: Page) {
    if (window.location.hash !== `#${next}`) window.location.hash = next;
    setPage(next);
    setPopup(null);
    setDrawer(false);
    setSearchOpen(false);
    setSearch("");
    window.scrollTo(0, 0);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }
  const upload = () => navigate("upload");
  async function open(id: string, analysisId?: string) {
    setActive(id);
    setAnalysisView(undefined);
    navigate("review");
    if (!analysisId || !token) return;

    const project = projects.find((item) => item.id === id);
    if (!project) return;
    try {
      const [analysisResult, graphResult, reviewsResult] = await Promise.all([
        getAnalysis(token, id, analysisId),
        getGraph(token, id, analysisId),
        getReviews(token, id, analysisId),
      ]);
      const projectRecord: ApiProject = {
        _id: project.id,
        name: project.name,
        description: "",
        createdAt: new Date(project.date).toISOString(),
        uploadStatus: "uploaded",
        analysisStatus: "completed",
      };
      setAnalysisView({
        ...mapProject(
          projectRecord,
          analysisResult.analysis,
          graphResult.graph,
          reviewsResult.reviews,
        ),
        analysisHistory: project.analysisHistory,
      });
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not load this analysis.");
    }
  }
  function logout() {
    localStorage.removeItem("devsense.token");
    setToken("");
    setAuthStatus("unauthenticated");
    setSessionError("");
    setProjects([]);
    setActive("");
    setAnalysisView(undefined);
    navigate("login");
  }
  function authenticate(nextToken: string, user: ApiUser) {
    localStorage.setItem("devsense.token", nextToken);
    setToken(nextToken);
    setAuthStatus("initializing");
    setSessionError("");
    setProfile((current) => ({ ...current, name: user.name, email: user.email }));
  }
  async function addRepository(file: File, projectName: string) {
    if (!token) throw new Error("Please sign in before uploading a repository.");
    const { project } = await createProject(token, { name: projectName });
    setProjects((current) => [
      mapProject(project),
      ...current.filter((item) => item.id !== project._id),
    ]);
    setActive(project._id);
    setAnalysisView(undefined);
    try {
      await uploadRepository(token, project._id, file);
      const completedProject = await loadProject(
        {
          ...project,
          uploadStatus: "uploaded",
          analysisStatus: "completed",
          uploadSizeBytes: file.size,
          uploadedAt: new Date().toISOString(),
        },
        token,
      );
      setProjects((current) => [
        completedProject,
        ...current.filter((item) => item.id !== completedProject.id),
      ]);
      setActive(completedProject.id);
      setToast("Repository analysed successfully.");
    } catch (error) {
      const uploadMessage = error instanceof Error ? error.message : "Repository upload failed.";
      try {
        await deleteProjectRequest(token, project._id);
        setProjects((current) => current.filter((item) => item.id !== project._id));
        if (active === project._id) setActive("");
      } catch (cleanupError) {
        if (cleanupError instanceof ApiError && cleanupError.status === 404) {
          setProjects((current) => current.filter((item) => item.id !== project._id));
        } else {
          let cleanupMessage =
            cleanupError instanceof Error
              ? cleanupError.message
              : "Automatic project cleanup could not be confirmed.";
          try {
            const { projects: records } = await listProjects(token);
            const retainedProject = records.find((record) => record._id === project._id);
            setProjects((current) =>
              retainedProject
                ? [
                    mapProject(retainedProject),
                    ...current.filter((item) => item.id !== project._id),
                  ]
                : current.filter((item) => item.id !== project._id),
            );
            if (!retainedProject && active === project._id) setActive("");
            if (retainedProject) {
              cleanupMessage = "The failed project was retained so you can retry or delete it.";
            }
          } catch (refreshError) {
            const refreshMessage =
              refreshError instanceof Error
                ? refreshError.message
                : "Could not refresh the project list.";
            cleanupMessage = `${cleanupMessage}; ${refreshMessage}`;
          }
          throw new Error(`${uploadMessage} Automatic cleanup failed: ${cleanupMessage}`);
        }
      }
      throw error;
    }
  }
  async function removeProject(project: Project) {
    if (!token) return;
    try {
      await deleteProjectRequest(token, project.id);
      setProjects((current) => current.filter((item) => item.id !== project.id));
      if (active === project.id) setActive("");
      setRemove(undefined);
      setToast("Project deleted.");
    } catch (error) {
      setRemove(undefined);
      setToast(error instanceof Error ? error.message : "Could not delete the project.");
    }
  }
  const matchedPages = pages.filter(([, label]) =>
    label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const matchedProjects = projects
    .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 5);
  const avatar = (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-petal font-bold text-plum">
      {initials}
    </span>
  );
  function nav(mobile = false) {
    return (
      <>
        <div className="flex h-[73px] items-center gap-3 px-5">
          <Mark />
          <div>
            <p className="text-lg leading-tight font-bold tracking-[-.035em] text-white">
              DevSense
            </p>
            <p className="text-xs text-[#debdcd]">Codebase Intelligence</p>
          </div>
          {mobile && (
            <button
              aria-label="Close navigation"
              className="ml-auto grid size-11 place-items-center rounded-lg text-white"
              onClick={() => setDrawer(false)}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        <nav aria-label="Workspace navigation" className="mt-6 px-3">
          <p className="mb-2 px-3 text-xs font-bold tracking-[.145em] text-[#d2acbe] uppercase">
            Workspace
          </p>
          {pages.map(([key, label, icon]) => (
            <div
              key={key}
              className={key === "settings" ? "mt-5 border-t border-[#543e51] pt-4" : "mb-1"}
            >
              <a
                href={`#${key}`}
                aria-current={page === key ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(key);
                }}
                className={`flex min-h-11 items-center gap-3 rounded-lg px-3 font-medium ${page === key ? "bg-primary font-bold text-[#251320]" : "text-[#f1dde8] hover:bg-[#493248]"}`}
              >
                <Icon name={icon} size={18} />
                {label}
                {page === key && <span className="ml-auto size-1.5 rounded-full bg-current" />}
              </a>
            </div>
          ))}
        </nav>
        <div className="mt-auto px-3 pb-4">
          <button
            onClick={() => navigate("settings")}
            className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-[#543e51] px-3 text-left text-white hover:bg-[#493248]"
          >
            {avatar}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{profile.name}</span>
              <span className="block truncate text-xs text-[#debdcd]">Personal workspace</span>
            </span>
            <Icon name="chevron" size={15} />
          </button>
        </div>
      </>
    );
  }
  if (authStatus === "initializing") {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper px-5">
        <p role="status" className="text-muted">
          Restoring your DevSense session…
        </p>
      </main>
    );
  }
  if (authStatus === "unavailable") {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper px-5">
        <section className={`${surface} w-full max-w-md p-6 text-center`}>
          <h1 className="text-xl font-bold">Could not restore your session</h1>
          <p role="alert" className="mt-2 text-muted">
            {sessionError}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="primary" onClick={() => setRestoreAttempt((attempt) => attempt + 1)}>
              Retry
            </Button>
            <Button icon="logout" onClick={logout}>
              Sign out
            </Button>
          </div>
        </section>
      </main>
    );
  }
  if (authStatus === "unauthenticated" && !auth) {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper px-5">
        <p role="status" className="text-muted">
          Redirecting to sign in…
        </p>
      </main>
    );
  }
  if (auth)
    return (
      <Auth
        key={page}
        page={page}
        navigate={navigate}
        profile={profile}
        update={setProfile}
        onAuthenticate={authenticate}
      />
    );
  return (
    <div className="min-h-dvh lg:pl-[234px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[234px] flex-col bg-plum lg:flex">
        {nav()}
      </aside>
      <dialog
        ref={drawerRef}
        aria-label="Mobile navigation"
        onCancel={() => setDrawer(false)}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(88vw,320px)] max-w-none bg-plum text-white backdrop:bg-plum/55 lg:hidden"
      >
        <div className="flex min-h-dvh flex-col">{nav(true)}</div>
      </dialog>
      <header className="relative z-20 flex min-h-[73px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line bg-white px-4 py-2 sm:px-7 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <div className="lg:hidden">
            <IconButton
              icon="menu"
              label="Open navigation"
              expanded={drawer}
              onClick={() => setDrawer(true)}
            />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden text-muted sm:inline">Workspace</span>
            <span className="hidden text-muted sm:inline">
              <Icon name="chevron" size={14} />
            </span>
            <span className="font-semibold">{title}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div
            className={`relative ${searchOpen ? "block" : "hidden sm:block"}`}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setSearchOpen(false);
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (matchedProjects[0] && search.trim()) open(matchedProjects[0].id);
                else if (matchedPages[0]) navigate(matchedPages[0][0]);
              }}
              className="flex min-h-11 w-44 items-center gap-2 rounded-lg border border-line bg-paper px-3 text-muted md:w-64"
            >
              <Icon name="search" size={17} />
              <input
                ref={searchRef}
                aria-label="Search workspace"
                placeholder="Search workspace…"
                className="w-full min-w-0 bg-transparent text-ink placeholder:text-muted"
                value={search}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSearchOpen(true);
                }}
              />
              <kbd className="hidden shrink-0 rounded border border-line bg-white px-1.5 py-0.5 text-xs md:block">
                ⌘ K
              </kbd>
            </form>
            {searchOpen && (
              <div
                className={`${surface} absolute top-full left-0 z-50 mt-2 w-[min(17rem,85vw)] p-2`}
              >
                {matchedPages.map(([key, label, icon]) => (
                  <button
                    key={key}
                    onClick={() => navigate(key)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-paper"
                  >
                    <Icon name={icon} size={17} />
                    {label}
                  </button>
                ))}
                {matchedProjects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => open(p.id)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left break-all hover:bg-paper"
                  >
                    <Icon name="folder" size={17} />
                    {p.name}
                  </button>
                ))}
                {!matchedPages.length && !matchedProjects.length && (
                  <p className="p-2 text-muted">No results found.</p>
                )}
              </div>
            )}
          </div>
          {!searchOpen && (
            <div className="sm:hidden">
              <IconButton
                icon="search"
                label="Search workspace"
                onClick={() => {
                  setSearchOpen(true);
                  requestAnimationFrame(() => searchRef.current?.focus());
                }}
              />
            </div>
          )}
          <div
            className="relative"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                setPopup((s) => (s === "notifications" ? null : s));
            }}
          >
            <IconButton
              icon="bell"
              label="Notifications"
              expanded={popup === "notifications"}
              onClick={() => setPopup(popup === "notifications" ? null : "notifications")}
            />
            {popup === "notifications" && (
              <div
                className={`${surface} absolute top-full right-0 z-40 mt-2 w-[min(16rem,78vw)] p-4`}
              >
                <p className="font-bold">Notifications</p>
                <p className="mt-2 text-muted">
                  {!profile.notices
                    ? "Scan notifications are disabled."
                    : latest
                      ? `Latest analysis available for ${latest.name}.`
                      : "You’re all caught up."}
                </p>
              </div>
            )}
          </div>
          <div
            className="relative border-l border-line pl-2 sm:pl-3"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                setPopup((s) => (s === "profile" ? null : s));
            }}
          >
            <button
              type="button"
              aria-label="Profile menu"
              aria-expanded={popup === "profile"}
              className="flex min-h-11 items-center gap-1.5 rounded-lg px-1 hover:bg-paper"
              onClick={() => setPopup(popup === "profile" ? null : "profile")}
            >
              {avatar}
              <Icon name="down" size={14} />
            </button>
            {popup === "profile" && (
              <div className={`${surface} absolute top-full right-0 z-40 mt-2 w-52 p-2`}>
                <p className="border-b border-line px-2 py-2 font-bold break-words">
                  {profile.name}
                </p>
                {(
                  [
                    ["settings", "Settings"],
                    ["login", "Sign out"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => {
                      setPopup(null);
                      if (key === "login") logout();
                      else navigate(key);
                    }}
                    className="min-h-11 w-full rounded-md px-2 text-left hover:bg-paper"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <main
        ref={main}
        tabIndex={-1}
        className="mx-auto max-w-[1550px] px-4 py-6 outline-none sm:px-7 lg:px-8 lg:py-7"
      >
        {page === "dashboard" && (
          <>
            <section className="relative isolate min-h-[214px] overflow-hidden rounded-2xl border border-[#efcbd0] bg-[#fce8e6] p-5 sm:p-7 lg:px-8">
              <HeroArt />
              <div className="relative lg:max-w-[59%]">
                <p className="mb-3 flex items-center gap-2 text-xs font-bold tracking-[.15em] text-berry uppercase">
                  <span className="size-1.5 rounded-full bg-berry" /> Engineering overview
                </p>
                <h1 className="text-[34px] leading-[1.12] font-bold tracking-[-.055em] sm:text-[42px]">
                  Welcome to DevSense
                </h1>
                <p className="mt-2.5 text-sm text-[#694756] sm:text-base">
                  Understand your codebase. Improve your engineering health.
                </p>
                <div className="mt-5">
                  <Button variant="primary" icon="plus" onClick={upload}>
                    Analyse New Repository
                  </Button>
                </div>
              </div>
            </section>
            <div className="mt-6 mb-3.5 flex flex-wrap items-end justify-between gap-1">
              <div>
                <h2 className="text-xl font-bold tracking-[-.035em]">Workspace overview</h2>
                <p className="mt-1 text-muted">
                  Static-analysis estimates from the most recent completed analysis. They are not
                  runtime results, test coverage, or security certification.
                </p>
              </div>
              <span className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted">
                <span className="size-1.5 rounded-full bg-primary" />
                {loadingProjects
                  ? "Loading projects…"
                  : latest?.analysisId
                    ? "Analysis available"
                    : "Awaiting first analysis"}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:gap-4">
              {(
                [
                  [
                    "Code Quality Score",
                    "logo",
                    latest?.qualityScore,
                    latest?.analysisId ? "Latest backend score" : "Score unavailable",
                  ],
                  [
                    "Engineering Health Score",
                    "activity",
                    latest?.healthScore,
                    latest?.analysisId ? "Latest backend score" : "Score unavailable",
                  ],
                  [
                    "Total Files Analysed",
                    "file",
                    latest?.analysisId ? latest.files.length : null,
                    latest?.analysisId ? "Source files in latest scan" : "No files analysed yet",
                  ],
                  [
                    "Total Dependencies",
                    "layers",
                    latest?.totalDependencies,
                    latest?.analysisId ? "Dependencies in latest scan" : "No dependency data yet",
                  ],
                ] as const
              ).map(([label, icon, value, note]) => (
                <article key={label} className={`${surface} px-[17px] pt-4 pb-3.5`}>
                  <div className="flex items-center gap-2.5">
                    <Tile icon={icon} />
                    <h3 className="font-semibold tracking-[-.025em]">{label}</h3>
                  </div>
                  <p className="mt-3 text-[28px] leading-none font-bold tracking-tight">
                    {count(value)}
                  </p>
                  <p className="mt-2 text-muted">{note}</p>
                </article>
              ))}
            </div>
            <div className="mt-4">
              <Section
                title="Score factors"
                detail="Health is the weighted mean of these dimensions. Code quality is the unweighted mean of complexity, maintainability, and code hygiene. Values are static-analysis estimates."
              >
                {latest?.scoreBreakdown ? (
                  <div className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
                    {Object.entries(latest.scoreBreakdown).map(([dimension, details]) => (
                      <article key={dimension} className="rounded-xl border border-line p-4">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="font-semibold">{dimension.replace(/([A-Z])/g, " $1")}</h3>
                          <span className="text-sm font-bold">{count(details.score)} / 100</span>
                        </div>
                        <p className="mt-1 text-xs text-muted">Health weight: {details.weight}%</p>
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
                          {details.drivers?.length ? (
                            details.drivers.map((driver) => <li key={driver}>{driver}</li>)
                          ) : (
                            <li>No heuristic deductions recorded.</li>
                          )}
                        </ul>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="p-5 text-muted">
                    Score factors will appear after a completed repository analysis.
                  </p>
                )}
              </Section>
            </div>
            <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
              <Trend period={period} setPeriod={setPeriod} projects={projects} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                <Risks project={latest} />
                <Tests project={latest} />
              </div>
            </div>
            <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
              <Section
                title="Recent Projects"
                detail="Open a repository to view its latest findings."
                action={
                  <button
                    className="flex min-h-11 items-center gap-1 rounded-lg px-2 font-semibold text-berry hover:bg-paper"
                    onClick={() => navigate("projects")}
                  >
                    View all <Icon name="arrow" size={16} />
                  </button>
                }
              >
                <ProjectTable projects={projects.slice(0, 4)} open={open} upload={upload} />
              </Section>
              <Section title="Recent Analysis Activity" detail="Your latest repository scans.">
                {projects.length ? (
                  <ul className="space-y-3 p-5">
                    {projects.slice(0, 4).map((p) => (
                      <li key={p.id} className="flex items-center gap-3">
                        <Tile icon="check" />
                        <button className="min-h-11 min-w-0 text-left" onClick={() => open(p.id)}>
                          <span className="block font-semibold break-all">{p.name}</span>
                          <span className="text-muted">
                            {dateText(p.date)} ·{" "}
                            {p.analysisStatus === "completed"
                              ? "Analysis complete"
                              : p.analysisStatus}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty
                    icon="clock"
                    title="No activity yet"
                    detail="Your completed scans will be listed here."
                  />
                )}
              </Section>
            </div>
          </>
        )}
        {page === "projects" && (
          <>
            <PageTitle
              label="Manage"
              title="Projects"
              detail="Manage your backend repositories and analysis results."
              action={
                <Button variant="primary" icon="plus" onClick={upload}>
                  Analyse New Repository
                </Button>
              }
            />
            <Section title="All projects" detail={`${projects.length} projects`}>
              <ProjectTable projects={projects} open={open} upload={upload} remove={setRemove} />
            </Section>
          </>
        )}
        {page === "history" && <AnalysisHistory projects={projects} open={open} upload={upload} />}
        {page === "upload" && <Upload add={addRepository} navigate={navigate} />}
        {page === "graph" && (
          <Graph
            projects={projects}
            project={selected}
            select={(id) => {
              setActive(id);
              setAnalysisView(undefined);
            }}
            upload={upload}
          />
        )}
        {page === "review" && (
          <Review
            key={`${selected?.id}-${selected?.analysisId}`}
            project={selected}
            upload={upload}
          />
        )}
        {page === "settings" && (
          <Settings profile={profile} update={setProfile} notify={setToast} logout={logout} />
        )}
        <footer className="mt-7 flex flex-wrap justify-between gap-2 border-t border-line pt-4 pb-1 text-muted">
          <span>DevSense · Codebase Intelligence</span>
          <span>Connected to DevSense API</span>
        </footer>
      </main>
      {toast && (
        <div
          role="status"
          className={`${surface} fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 px-4 py-2`}
        >
          <span className="text-[#345d49]">
            <Icon name="check" />
          </span>
          {toast}
          <IconButton icon="close" label="Dismiss notification" onClick={() => setToast("")} />
        </div>
      )}
      {remove && (
        <Confirm
          name={remove.name}
          cancel={() => setRemove(undefined)}
          yes={() => {
            void removeProject(remove);
          }}
        />
      )}
    </div>
  );
}
