const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");
const User = require("../models/user");
const projectController = require("../controllers/projectController");
const authController = require("../controllers/authController");
const uploadController = require("../controllers/uploadController");
const { seedDemoData } = require("../scripts/seedDemo");
const requireOwnedProject = require("../middleware/projectOwnership");

const id = () => new mongoose.Types.ObjectId();

const validAnalysis = (projectId) => ({
  projectId,
  source: { archiveName: "fixture.zip", uploadedAt: new Date() },
  totalFiles: 2,
  totalLines: 30,
  totalImports: 3,
  totalExports: 1,
  totalDependencies: 2,
  codeQualityScore: 82,
  healthScore: 79,
  riskOverview: { high: 0, medium: 1, low: 2 },
  testIndicator: { testFiles: 1, hasTests: true, coveragePercentage: null },
  largeFiles: 0,
  duplicateCodeIndicators: 0,
  circularDependencyCount: 0,
  unusedDependencyCount: 0,
  scoreBreakdown: {
    complexity: { score: 90, weight: 25 },
    dependencyHealth: { score: 90, weight: 25 },
    maintainability: { score: 80, weight: 20 },
    testSignals: { score: 100, weight: 20 },
    codeHygiene: { score: 90, weight: 10 },
  },
});

function responseRecorder() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("Demo seeding requires explicit opt-in and refuses production mode", async () => {
  const previousSeedFlag = process.env.SEED_DEMO_DATA;
  const previousNodeEnv = process.env.NODE_ENV;

  try {
    delete process.env.SEED_DEMO_DATA;
    await assert.rejects(seedDemoData(), /Set SEED_DEMO_DATA=true/);

    process.env.SEED_DEMO_DATA = "true";
    process.env.NODE_ENV = "production";
    await assert.rejects(seedDemoData(), /disabled when NODE_ENV=production/);
  } finally {
    if (previousSeedFlag === undefined) delete process.env.SEED_DEMO_DATA;
    else process.env.SEED_DEMO_DATA = previousSeedFlag;

    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("User normalizes email, hashes passwords before save, and hides the hash", async () => {
  const user = new User({
    name: "Test User",
    email: "  User@Example.com ",
    password: "correct-horse",
  });

  assert.equal(user.email, "user@example.com");
  await User.schema.s.hooks.execPre("save", user, []);

  assert.notEqual(user.password, "correct-horse");
  assert.equal(await bcrypt.compare("correct-horse", user.password), true);
  assert.equal(user.toJSON().password, undefined);
  assert.equal(User.schema.path("password").options.select, false);
  assert.ok(
    User.schema.indexes().some(
      ([keys, options]) => keys.email === 1 && options.unique === true
    )
  );
});

test("Registration returns a safe user object and handles duplicate-email races", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  let createAttempts = 0;
  User.findOne = async () => null;
  User.create = async (input) => {
    createAttempts += 1;
    assert.equal(input.password, "correct-horse");

    if (createAttempts === 1) {
      return {
        _id: id(),
        name: input.name,
        email: input.email,
      };
    }

    const error = new Error("duplicate key");
    error.code = 11000;
    throw error;
  };

  try {
    const success = responseRecorder();
    await authController.register(
      {
        body: {
          name: "Test User",
          email: "User@Example.com",
          password: "correct-horse",
        },
      },
      success
    );
    assert.equal(success.statusCode, 201);
    assert.equal(success.body.user.password, undefined);

    const duplicate = responseRecorder();
    await authController.register(
      {
        body: {
          name: "Test User",
          email: "User@Example.com",
          password: "correct-horse",
        },
      },
      duplicate
    );
    assert.equal(duplicate.statusCode, 409);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test("Project validates owner and upload/analysis states and hides internal paths", async () => {
  const uploadedAt = new Date();
  const project = new Project({
    ownerId: id(),
    name: "  DevSense  ",
    uploadedFilePath: "C:\\private\\archive.zip",
    storedFileName: "7ffb0ac4-a7b5-48f7-937b-2e98a71856f8.zip",
    uploadSizeBytes: 123,
    uploadedAt,
    analysisJobId: "private-job-id",
    analysisHeartbeatAt: new Date(),
    analysisCleanupPending: true,
    deletionLeaseId: "private-deletion-lease",
  });

  await project.validate();
  assert.equal(project.name, "DevSense");
  assert.equal(project.uploadStatus, "pending");
  assert.equal(project.analysisStatus, "pending");
  assert.equal(project.toJSON().uploadedFilePath, undefined);
  assert.equal(project.toJSON().analysisJobId, undefined);
  assert.equal(project.toJSON().analysisHeartbeatAt, undefined);
  assert.equal(project.toJSON().analysisCleanupPending, undefined);
  assert.equal(project.toJSON().deletionLeaseId, undefined);
  assert.equal(project.uploadSizeBytes, 123);
  assert.equal(project.uploadedAt.getTime(), uploadedAt.getTime());
  assert.ok(
    Project.schema.indexes().some(([keys]) => keys.ownerId === 1)
  );

  const invalid = new Project({ ownerId: "not-an-object-id", name: "Broken" });
  await assert.rejects(invalid.validate(), (error) =>
    Boolean(error.errors.ownerId)
  );

  const invalidUploadSize = new Project({
    ownerId: id(),
    name: "Invalid upload metadata",
    uploadSizeBytes: 1.5,
  });
  await assert.rejects(invalidUploadSize.validate(), (error) =>
    Boolean(error.errors.uploadSizeBytes)
  );
});

test("Analysis requires calculated metrics and rejects out-of-range scores", async () => {
  const projectId = id();
  const analysis = new Analysis(validAnalysis(projectId));
  await analysis.validate();

  const invalidScore = new Analysis({
    ...validAnalysis(projectId),
    codeQualityScore: 101,
  });
  await assert.rejects(invalidScore.validate(), (error) =>
    Boolean(error.errors.codeQualityScore)
  );

  const invalidReference = new Analysis({
    ...validAnalysis(projectId),
    projectId: "invalid-id",
  });
  await assert.rejects(invalidReference.validate(), (error) =>
    Boolean(error.errors.projectId)
  );

  assert.ok(
    Analysis.schema.indexes().some(
      ([keys]) => keys.projectId === 1 && keys.createdAt === -1
    )
  );
});

test("Dependency validates graph endpoints and derives node/edge totals", async () => {
  const projectId = id();
  const analysisId = id();
  const graph = new Dependency({
    projectId,
    analysisId,
    nodes: [
      { id: "src/App.jsx", fileName: "src/App.jsx" },
      { id: "src/main.jsx", fileName: "src/main.jsx" },
    ],
    edges: [
      { source: "src/App.jsx", target: "src/main.jsx" },
      { source: "src/main.jsx", target: "src/App.jsx" },
    ],
    circularDependencies: [["src/App.jsx", "src/main.jsx"]],
    circularDependencyPaths: [
      ["src/App.jsx", "src/main.jsx", "src/App.jsx"],
    ],
    circularEdges: [
      { source: "src/App.jsx", target: "src/main.jsx" },
      { source: "src/main.jsx", target: "src/App.jsx" },
    ],
  });

  await graph.validate();
  assert.equal(graph.totalNodes, 2);
  assert.equal(graph.totalEdges, 2);
  assert.ok(
    Dependency.schema.indexes().some(
      ([keys, options]) => keys.analysisId === 1 && options.unique === true
    )
  );

  const invalid = new Dependency({
    projectId,
    analysisId: id(),
    nodes: [{ id: "src/App.jsx", fileName: "src/App.jsx" }],
    edges: [{ source: "src/App.jsx", target: "src/Missing.jsx" }],
  });
  await assert.rejects(invalid.validate(), (error) =>
    Boolean(error.errors["edges.0"])
  );

  const invalidCycle = new Dependency({
    projectId,
    analysisId: id(),
    nodes: [
      { id: "src/App.jsx", fileName: "src/App.jsx" },
      { id: "src/main.jsx", fileName: "src/main.jsx" },
    ],
    edges: [{ source: "src/App.jsx", target: "src/main.jsx" }],
    circularDependencyPaths: [
      ["src/App.jsx", "src/main.jsx", "src/App.jsx"],
    ],
  });
  await assert.rejects(
    invalidCycle.validate(),
    (error) =>
      Object.keys(error.errors).some((key) =>
        key.startsWith("circularDependencyPaths")
      )
  );
});

test("Review requires a valid severity and positive integer line number", async () => {
  const review = new Review({
    projectId: id(),
    analysisId: id(),
    fileName: "src/App.jsx",
    issueType: "large-file",
    severity: "medium",
    description: "File exceeds the configured size heuristic.",
    recommendation: "Review its responsibilities.",
    lineNumber: 12,
  });
  await review.validate();

  const invalid = new Review({
    projectId: id(),
    analysisId: id(),
    fileName: "src/App.jsx",
    issueType: "large-file",
    severity: "urgent",
    description: "Invalid severity",
    lineNumber: 1.5,
  });
  await assert.rejects(invalid.validate(), (error) =>
    Boolean(error.errors.severity && error.errors.lineNumber)
  );
});

test("Project details reject invalid IDs and scope lookups to the authenticated owner", async () => {
  const invalidResponse = responseRecorder();
  await projectController.getProjectById(
    { params: { id: "not-an-object-id" }, user: { userId: id() } },
    invalidResponse
  );
  assert.equal(invalidResponse.statusCode, 400);

  const ownerId = id();
  const projectId = id();
  const originalFindOne = Project.findOne;
  let observedFilter;
  Project.findOne = (filter) => {
    observedFilter = filter;
    return Promise.resolve(null);
  };

  try {
    const response = responseRecorder();
    await projectController.getProjectById(
      { params: { id: projectId.toString() }, user: { userId: ownerId } },
      response
    );
    assert.equal(response.statusCode, 404);
    assert.equal(observedFilter._id, projectId.toString());
    assert.equal(observedFilter.ownerId, ownerId);
  } finally {
    Project.findOne = originalFindOne;
  }
});

test("Owned-project middleware scopes access to the authenticated user", async () => {
  const projectId = id();
  const ownerId = id();
  const originalFindOne = Project.findOne;
  let observedFilter;
  Project.findOne = (filter) => {
    observedFilter = filter;
    return { select: async () => null };
  };

  try {
    const response = responseRecorder();
    let nextCalled = false;
    await requireOwnedProject(
      {
        params: { id: projectId.toString() },
        user: { userId: ownerId },
      },
      response,
      () => {
        nextCalled = true;
      }
    );

    assert.equal(response.statusCode, 404);
    assert.equal(nextCalled, false);
    assert.equal(observedFilter._id, projectId.toString());
    assert.equal(observedFilter.ownerId, ownerId);
  } finally {
    Project.findOne = originalFindOne;
  }
});

test("Upload status exposes metadata but never the private stored path", () => {
  const response = responseRecorder();
  const project = new Project({
    ownerId: id(),
    name: "Upload status",
    originalFileName: "source.zip",
    storedFileName: "7ffb0ac4-a7b5-48f7-937b-2e98a71856f8.zip",
    uploadedFilePath: "C:\\private\\uploads\\archive.zip",
    uploadSizeBytes: 123,
    uploadedAt: new Date(),
    uploadStatus: "uploaded",
    analysisStatus: "completed",
  });

  uploadController.getUploadStatus({ project }, response);
  assert.equal(response.body.uploadStatus, "uploaded");
  assert.equal(response.body.storedFileName, project.storedFileName);
  assert.equal(response.body.uploadSizeBytes, 123);
  assert.equal(response.body.uploadedFilePath, undefined);
});
