const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const yazl = require("yazl");

const {
  extractRepositoryArchive,
  safeEntryPath,
} = require("../services/archiveService");
const { analyzeRepository } = require("../services/analysisService");
const { parseSourceFile } = require("../services/parserService");
const {
  dependencyAnalysis,
  findCircularComponents,
} = require("../services/dependencyService");
const { getChangeImpact } = require("../services/impactService");
const { assessRepository } = require("../services/riskService");
const { scanRepository, RepositoryScanError } = require("../services/repositoryScanner");
const {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_PATH_DEPTH,
} = require("../services/analysisConfig");

const createZip = (entries) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const chunks = [];
    zip.outputStream.on("data", (chunk) => chunks.push(chunk));
    zip.outputStream.once("error", reject);
    zip.outputStream.once("end", () => resolve(Buffer.concat(chunks)));
    for (const entry of entries) {
      zip.addBuffer(Buffer.from(entry.content), entry.name, entry.options);
    }
    zip.end();
  });

test("Archive extraction rejects traversal paths and malformed ZIP input", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-test-"));
  const extractionRoot = path.join(workspace, "extract");

  try {
    const safeEntryName = "aa/outside.js";
    const traversalArchive = await createZip([
      { name: safeEntryName, content: "export const unsafe = true;" },
    ]);
    const safeEntryBytes = Buffer.from(safeEntryName);
    const traversalEntryBytes = Buffer.from("../outside.js");
    let entryNameOffset = traversalArchive.indexOf(safeEntryBytes);
    assert.notEqual(entryNameOffset, -1);
    while (entryNameOffset !== -1) {
      traversalEntryBytes.copy(traversalArchive, entryNameOffset);
      entryNameOffset = traversalArchive.indexOf(
        safeEntryBytes,
        entryNameOffset + safeEntryBytes.length
      );
    }
    await assert.rejects(
      extractRepositoryArchive(traversalArchive, extractionRoot),
      (error) => error.name === "ArchiveError" && error.statusCode === 400
    );
    await assert.rejects(fs.access(path.join(workspace, "outside.js")));
    await assert.rejects(
      extractRepositoryArchive(Buffer.from("not a ZIP"), extractionRoot),
      /not a valid ZIP/
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("Archive extraction rejects symbolic links without writing their targets", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    {
      name: "repo/link.js",
      content: "outside.js",
      options: { mode: 0o120777 },
    },
  ]);

  try {
    await assert.rejects(
      extractRepositoryArchive(archive, extractionRoot),
      /symbolic link or special file/
    );
    await assert.rejects(fs.access(path.join(extractionRoot, "repo", "link.js")));
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("ZIP extraction accepts Unicode paths and harmless dot segments", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-unicode-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    { name: "./repo/src/á/模块.js", content: "export const value = 1;" },
  ]);
  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const scan = await scanRepository(extractionRoot);
    assert.deepEqual(scan.files.map((file) => file.path), ["repo/src/á/模块.js"]);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("ZIP extraction rejects duplicate, deeply nested, and unsafe Windows paths", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-path-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const duplicateArchive = await createZip([
    { name: "repo/src/index.js", content: "export const a = 1;" },
    { name: "repo/src/index.js", content: "export const b = 2;" },
  ]);

  try {
    await assert.rejects(
      extractRepositoryArchive(duplicateArchive, extractionRoot),
      /duplicate entry paths/
    );
    assert.throws(
      () =>
        safeEntryPath(
          extractionRoot,
          `${Array.from({ length: MAX_ARCHIVE_PATH_DEPTH + 1 }, () => "x").join("/")}/a.js`
        ),
      /unsafe entry path/
    );
    assert.throws(
      () => safeEntryPath(extractionRoot, "repo/src/file.js:secret"),
      /unsafe entry path/
    );
    assert.throws(
      () => safeEntryPath(extractionRoot, "repo/src/CON.js"),
      /unsafe entry path/
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("ZIP extraction rejects empty archives, excessive entry counts, and compression bombs", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-limits-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const emptyArchive = await createZip([]);
  const tooManyEntries = await createZip(
    Array.from({ length: MAX_ARCHIVE_ENTRIES + 1 }, (_value, index) => ({
      name: `repo/src/f${index}.js`,
      content: "x",
    }))
  );
  const highlyCompressed = await createZip([
    {
      name: "repo/src/repeated.js",
      content: `/*${"x".repeat(10000)}*/`,
    },
  ]);

  try {
    await extractRepositoryArchive(emptyArchive, extractionRoot);
    await assert.rejects(
      scanRepository(extractionRoot),
      (error) =>
        error instanceof RepositoryScanError &&
        /no supported JavaScript or JSX/.test(error.message)
    );
    await assert.rejects(
      extractRepositoryArchive(tooManyEntries, extractionRoot),
      /too many entries/
    );
    await assert.rejects(
      extractRepositoryArchive(highlyCompressed, extractionRoot),
      /excessive compression ratio/
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("Repository analysis computes real source metrics, cycles, and findings", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    {
      name: "repo/package.json",
      content: JSON.stringify({
        dependencies: { react: "^18.0.0", "unused-lib": "^1.0.0" },
      }),
    },
    {
      name: "repo/src/a.js",
      content: 'import React from "react";\nimport { b } from "./b";\n// TODO follow up\nexport const a = b;\n',
    },
    {
      name: "repo/src/b.js",
      content: 'import { a } from "./a";\nexport const b = a;\n',
    },
    {
      name: "repo/src/a.test.js",
      content: 'import { a } from "./a";\ntest("a", () => a);\n',
    },
    {
      name: "repo/node_modules/ignored.js",
      content: "this is excluded",
    },
  ]);
  const projectId = "65a000000000000000000001";

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "repo.zip",
      projectId,
    });

    assert.equal(result.analysis.projectId, projectId);
    assert.equal(result.analysis.source.archiveName, "repo.zip");
    assert.equal(result.analysis.totalFiles, 3);
    assert.equal(result.analysis.testIndicator.testFiles, 1);
    assert.equal(result.analysis.testIndicator.coveragePercentage, null);
    assert.equal(result.analysis.unusedDependencyCount, 1);
    assert.equal(result.analysis.circularDependencyCount, 1);
    assert.equal(result.graph.nodes.length, 3);
    assert.equal(result.graph.circularDependencies.length, 1);
    assert.deepEqual(result.graph.circularDependencyPaths[0], [
      "repo/src/a.js",
      "repo/src/b.js",
      "repo/src/a.js",
    ]);
    assert.deepEqual(result.graph.circularEdges, [
      { source: "repo/src/a.js", target: "repo/src/b.js" },
      { source: "repo/src/b.js", target: "repo/src/a.js" },
    ]);
    assert.ok(result.findings.some((finding) => finding.issueType === "circular-dependency"));
    assert.ok(
      Object.values(result.analysis.scoreBreakdown).every(
        ({ score, weight }) => score >= 0 && score <= 100 && weight >= 0
      )
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("CSS and JSON imports with matching source basenames do not create self-cycles", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-asset-cycle-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    {
      name: "repo/jsconfig.json",
      content: JSON.stringify({
        compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } },
      }),
    },
    { name: "repo/src/App.js", content: 'import "./App.css";\n' },
    { name: "repo/src/App.css", content: "body { color: red; }\n" },
    { name: "repo/src/data.js", content: 'import data from "./data.json";\nexport default data;\n' },
    { name: "repo/src/data.json", content: "{\"value\":1}" },
    { name: "repo/src/main.jsx", content: 'import "@/App.css";\n' },
  ]);

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "assets.zip",
      projectId: "65a000000000000000000003",
    });

    assert.deepEqual(result.graph.edges, []);
    assert.deepEqual(result.graph.circularDependencies, []);
    assert.deepEqual(result.graph.circularDependencyPaths, []);
    assert.deepEqual(result.graph.circularEdges, []);
    assert.equal(result.analysis.circularDependencyCount, 0);
    assert.equal(
      result.findings.some((finding) => finding.issueType === "circular-dependency"),
      false
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("An explicit TypeScript import does not fall back to a same-basename JavaScript file", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-unsupported-import-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    { name: "repo/src/App.js", content: 'import "./App.ts";\n' },
    { name: "repo/src/App.ts", content: "export const app = true;\n" },
  ]);

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "unsupported-import.zip",
      projectId: "65a000000000000000000005",
    });

    assert.deepEqual(result.graph.edges, []);
    assert.deepEqual(result.graph.circularDependencies, []);
    assert.deepEqual(result.analysis.unresolvedImports, [
      { path: "repo/src/App.js", source: "./App.ts" },
    ]);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("CSS and JSON imports with query suffixes do not create source edges or cycles", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-query-asset-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    { name: "repo/src/App.js", content: 'import "./App.css?inline";\n' },
    { name: "repo/src/App.css", content: "body { color: red; }\n" },
    {
      name: "repo/src/data.js",
      content: 'import data from "./data.json?raw";\nexport default data;\n',
    },
    { name: "repo/src/data.json", content: "{\"value\":1}" },
  ]);

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "query-assets.zip",
      projectId: "65a000000000000000000006",
    });

    assert.deepEqual(result.graph.edges, []);
    assert.deepEqual(result.graph.circularDependencies, []);
    assert.deepEqual(result.graph.circularDependencyPaths, []);
    assert.deepEqual(result.graph.circularEdges, []);
    assert.equal(result.analysis.circularDependencyCount, 0);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("A genuine source self-import remains a circular dependency", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-self-cycle-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const selfPath = "repo/src/self.js";
  const archive = await createZip([
    { name: selfPath, content: 'import "./self.js";\n' },
  ]);

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "self-import.zip",
      projectId: "65a000000000000000000004",
    });

    assert.deepEqual(result.graph.edges, [{ source: selfPath, target: selfPath }]);
    assert.deepEqual(result.graph.circularDependencies, [[selfPath]]);
    assert.deepEqual(result.graph.circularDependencyPaths, [[selfPath, selfPath]]);
    assert.deepEqual(result.graph.circularEdges, [{ source: selfPath, target: selfPath }]);
    assert.equal(result.analysis.circularDependencyCount, 1);
    assert.ok(
      result.findings.some((finding) => finding.issueType === "circular-dependency")
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("Import analysis resolves aliases and literal dynamic imports without treating assets as JS", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-import-test-"));
  const extractionRoot = path.join(workspace, "extract");
  const archive = await createZip([
    {
      name: "repo/jsconfig.json",
      content: JSON.stringify({
        compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } },
      }),
    },
    {
      name: "repo/package.json",
      content: JSON.stringify({ dependencies: { react: "^19.0.0" } }),
    },
    {
      name: "repo/src/main.jsx",
      content:
        'import React from "react";\nimport value from "@/lib/value";\nimport "./theme.css";\nimport data from "./data.json";\nconst lazy = import("./lazy");\nimport "./missing";\n',
    },
    { name: "repo/src/lib/value.js", content: "export default 1;" },
    { name: "repo/src/lazy.jsx", content: "export default null;" },
    { name: "repo/src/theme.css", content: "body { color: red; }" },
    { name: "repo/src/data.json", content: "{\"value\":1}" },
  ]);

  try {
    await extractRepositoryArchive(archive, extractionRoot);
    const result = await analyzeRepository({
      rootDirectory: extractionRoot,
      archiveName: "imports.zip",
      projectId: "65a000000000000000000002",
    });

    assert.deepEqual(
      result.graph.edges
        .map((edge) => `${edge.source}>${edge.target}`)
        .sort(),
      [
        "repo/src/main.jsx>repo/src/lazy.jsx",
        "repo/src/main.jsx>repo/src/lib/value.js",
      ]
    );
    assert.deepEqual(result.analysis.externalDependencies, ["react"]);
    assert.deepEqual(result.analysis.unresolvedImports, [
      { path: "repo/src/main.jsx", source: "./missing" },
    ]);
    assert.ok(
      result.analysis.parserErrors.length === 0,
      "JSX imports and dynamic imports should parse cleanly"
    );
    assert.ok(
      result.findings.some(
        (finding) =>
          finding.issueType === "unresolved-import" &&
          finding.description.includes("./missing")
      )
    );
    assert.equal(
      result.findings.some((finding) =>
        finding.description.includes("./theme.css")
      ),
      false
    );
    assert.equal(
      result.findings.some((finding) =>
        finding.description.includes("./data.json")
      ),
      false
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("Cycle metadata includes every intra-component edge and verified paths", () => {
  const files = ["a.js", "b.js", "c.js", "d.js", "e.js", "outside.js"].map(
    (path) => ({ path })
  );
  const imports = {
    "a.js": ["./b.js", "./c.js", "./outside.js"],
    "b.js": ["./c.js"],
    "c.js": ["./a.js"],
    "d.js": ["./e.js"],
    "e.js": ["./d.js"],
    "outside.js": [],
  };
  const parsedByPath = new Map(
    Object.entries(imports).map(([path, specifiers]) => [
      path,
      { imports: specifiers, exports: 0, functions: 0, todoCount: 0, parseError: null },
    ])
  );
  const graph = dependencyAnalysis(files, parsedByPath);

  assert.equal(graph.circularDependencies.length, 2);
  assert.deepEqual(
    graph.circularEdges.map(({ source, target }) => `${source}>${target}`).sort(),
    [
      "a.js>b.js",
      "a.js>c.js",
      "b.js>c.js",
      "c.js>a.js",
      "d.js>e.js",
      "e.js>d.js",
    ]
  );
  assert.equal(graph.circularDependencyPaths.length, 2);
  for (const cycle of graph.circularDependencyPaths) {
    assert.equal(cycle[0], cycle.at(-1));
    for (let index = 0; index < cycle.length - 1; index += 1) {
      assert.ok(
        graph.edges.some(
          (edge) =>
            edge.source === cycle[index] && edge.target === cycle[index + 1]
        )
      );
    }
  }
  assert.ok(!graph.circularEdges.some((edge) => edge.target === "outside.js"));
});

test("Cycle detection handles the maximum configured source-file count", () => {
  const nodeIds = Array.from({ length: 1500 }, (_value, index) => `f${index}.js`);
  const edges = nodeIds.map((source, index) => ({
    source,
    target: nodeIds[(index + 1) % nodeIds.length],
  }));
  const components = findCircularComponents(nodeIds, edges);

  assert.equal(components.length, 1);
  assert.equal(components[0].length, nodeIds.length);
});

test("Score formulas are bounded, deterministic, and expose every deduction driver", () => {
  const graph = {
    circularDependencies: [["a.js", "b.js"]],
    circularDependencyPaths: [["a.js", "b.js", "a.js"]],
    unresolvedImports: [
      { path: "a.js", source: "./missing-one" },
      { path: "a.js", source: "./missing-two" },
    ],
    metricsByFile: [
      {
        path: "a.js",
        lines: 301,
        fanOut: 11,
        functions: 21,
        todoCount: 3,
        parseError: false,
      },
    ],
  };
  const metrics = {
    duplicateCodeIndicators: 2,
    testIndicator: { hasTests: false, testFiles: 0, coveragePercentage: null },
    unusedDependencyCount: null,
    parserErrors: [{ path: "a.js", message: "Unexpected token" }],
    totalTodos: 3,
  };
  const first = assessRepository({ metrics, graph });
  const second = assessRepository({ metrics, graph });

  assert.equal(first.healthScore, 67);
  assert.equal(first.codeQualityScore, 78);
  assert.deepEqual(first, second);
  assert.equal(first.scoreBreakdown.complexity.score, 84);
  assert.equal(first.scoreBreakdown.dependencyHealth.score, 64);
  assert.equal(first.scoreBreakdown.maintainability.score, 72);
  assert.equal(first.scoreBreakdown.testSignals.score, 40);
  assert.equal(first.scoreBreakdown.codeHygiene.score, 79);
  assert.ok(
    Object.values(first.scoreBreakdown).every(
      ({ score, weight, drivers }) =>
        score >= 0 &&
        score <= 100 &&
        weight >= 0 &&
        Array.isArray(drivers)
    )
  );
  assert.ok(first.findings.some((finding) => finding.issueType === "high-function-count"));
  assert.ok(
    first.findings.some((finding) =>
      finding.description.includes("a.js -> b.js -> a.js")
    )
  );
});

test("Parser records static require and literal dynamic imports only", () => {
  const parsed = parseSourceFile({
    path: "src/loader.js",
    source:
      'const local = require("./local");\nconst lazy = import("./lazy");\nimport(`./${name}`);\n',
  });

  assert.deepEqual(parsed.imports.sort(), ["./lazy", "./local"]);
  assert.equal(parsed.parseError, null);
});

test("Scanner rejects repositories with only unsupported TypeScript sources", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-scan-test-"));
  try {
    await fs.writeFile(path.join(workspace, "main.ts"), "export const value = 1;");
    await assert.rejects(
      scanRepository(workspace),
      (error) =>
        error instanceof RepositoryScanError &&
        /no supported JavaScript or JSX/.test(error.message)
    );
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("Change impact handles cycles without repeating files", () => {
  const impact = getChangeImpact(
    {
      nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      edges: [
        { source: "b", target: "a" },
        { source: "c", target: "b" },
        { source: "a", target: "c" },
      ],
    },
    "a"
  );

  assert.deepEqual(impact.directDependents, ["b"]);
  assert.deepEqual(impact.transitiveDependents, ["c"]);
  assert.deepEqual(impact.allDependents, ["b", "c"]);
  assert.equal(getChangeImpact({ nodes: [], edges: [] }, "missing"), null);
});
