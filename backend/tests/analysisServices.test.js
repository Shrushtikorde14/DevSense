const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const yazl = require("yazl");

const { extractRepositoryArchive } = require("../services/archiveService");
const { analyzeRepository } = require("../services/analysisService");
const { getChangeImpact } = require("../services/impactService");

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
