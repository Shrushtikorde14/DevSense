const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");
const User = require("../models/user");

const testMongoUri = process.env.MONGODB_TEST_URI;

test(
  "MongoDB persists unique users, owned projects, analyses, graphs, and reviews",
  { skip: !testMongoUri && "Set MONGODB_TEST_URI to run isolated MongoDB integration tests" },
  async () => {
    const databaseName = `devsense_test_${process.pid}_${Date.now()}`;
    let connected = false;

    try {
      await mongoose.connect(testMongoUri, {
        dbName: databaseName,
        serverSelectionTimeoutMS: 5000,
      });
      connected = true;

      await Promise.all(
        [User, Project, Analysis, Dependency, Review].map((model) =>
          model.init()
        )
      );

      const owner = await User.create({
        name: "Integration Owner",
        email: " Owner@Example.com ",
        password: "integration-password",
      });
      const storedUser = await User.findById(owner._id).select("+password");
      assert.equal(owner.email, "owner@example.com");
      assert.equal(
        await bcrypt.compare("integration-password", storedUser.password),
        true
      );
      assert.equal(
        (await User.findById(owner._id).lean()).password,
        undefined
      );
      await assert.rejects(
        User.create({
          name: "Duplicate",
          email: "OWNER@example.com",
          password: "integration-password",
        }),
        (error) => error.code === 11000
      );

      const otherUser = await User.create({
        name: "Other Owner",
        email: "other@example.com",
        password: "integration-password",
      });
      const project = await Project.create({
        ownerId: owner._id,
        name: "Fixture repository",
      });
      assert.equal(
        await Project.findOne({ _id: project._id, ownerId: otherUser._id }),
        null
      );

      const analysis = await Analysis.create({
        projectId: project._id,
        source: {
          archiveName: "fixture.zip",
          uploadedAt: new Date(),
        },
        totalFiles: 2,
        totalLines: 30,
        totalImports: 3,
        totalExports: 1,
        totalDependencies: 1,
        codeQualityScore: 82,
        healthScore: 79,
        riskOverview: { high: 0, medium: 1, low: 2 },
        testIndicator: {
          testFiles: 1,
          hasTests: true,
          coveragePercentage: null,
        },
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
      assert.equal(
        (await Analysis.find({ projectId: project._id })).length,
        1
      );

      const graph = await Dependency.create({
        projectId: project._id,
        analysisId: analysis._id,
        nodes: [
          { id: "src/App.jsx", fileName: "src/App.jsx" },
          { id: "src/main.jsx", fileName: "src/main.jsx" },
        ],
        edges: [{ source: "src/App.jsx", target: "src/main.jsx" }],
      });
      assert.equal(graph.totalNodes, 2);
      assert.equal(graph.totalEdges, 1);
      await assert.rejects(
        Dependency.create({
          projectId: project._id,
          analysisId: analysis._id,
        }),
        (error) => error.code === 11000
      );

      const review = await Review.create({
        projectId: project._id,
        analysisId: analysis._id,
        fileName: "src/App.jsx",
        issueType: "large-file",
        severity: "medium",
        description: "Fixture finding",
        recommendation: "Review the file's responsibilities.",
        lineNumber: 12,
      });
      assert.equal(
        (await Review.find({ projectId: project._id, severity: "medium" }))
          .length,
        1
      );
      assert.equal(review.analysisId.toString(), analysis._id.toString());
    } finally {
      try {
        if (connected) {
          await mongoose.connection.dropDatabase();
        }
      } finally {
        await mongoose.disconnect();
      }
    }
  }
);
