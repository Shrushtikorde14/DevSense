
const mongoose = require("mongoose");

const countField = () => ({
  type: Number,
  required: true,
  min: 0,
  validate: {
    validator: Number.isInteger,
    message: "Value must be a non-negative integer",
  },
});

const riskOverviewSchema = new mongoose.Schema(
  {
    high: countField(),
    medium: countField(),
    low: countField(),
  },
  { _id: false }
);

const testIndicatorSchema = new mongoose.Schema(
  {
    testFiles: countField(),
    hasTests: { type: Boolean, required: true },
    coveragePercentage: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
    },
  },
  { _id: false }
);

const metricByFileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, trim: true, maxlength: 512 },
    extension: { type: String, required: true, trim: true, maxlength: 10 },
    bytes: countField(),
    lines: countField(),
    imports: countField(),
    fanIn: countField(),
    fanOut: countField(),
    functions: countField(),
    todoCount: countField(),
    parseError: { type: Boolean, default: false },
  },
  { _id: false }
);

const parserErrorSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, trim: true, maxlength: 512 },
    message: { type: String, required: true, maxlength: 1000 },
  },
  { _id: false }
);

const unresolvedImportSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, trim: true, maxlength: 512 },
    source: { type: String, required: true, trim: true, maxlength: 512 },
  },
  { _id: false }
);

const scoreDimensionSchema = new mongoose.Schema(
  {
    score: { type: Number, required: true, min: 0, max: 100 },
    weight: { type: Number, required: true, min: 0, max: 100 },
    drivers: { type: [String], default: [] },
  },
  { _id: false }
);

const scoreBreakdownSchema = new mongoose.Schema(
  {
    complexity: { type: scoreDimensionSchema, required: true },
    dependencyHealth: { type: scoreDimensionSchema, required: true },
    maintainability: { type: scoreDimensionSchema, required: true },
    testSignals: { type: scoreDimensionSchema, required: true },
    codeHygiene: { type: scoreDimensionSchema, required: true },
  },
  { _id: false }
);

const sourceSchema = new mongoose.Schema(
  {
    archiveName: { type: String, required: true, trim: true, maxlength: 255 },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false }
);

const analysisSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    analysisJobId: { type: String, select: false, index: true },
    source: { type: sourceSchema, required: true },
    totalFiles: countField(),
    totalLines: countField(),
    totalImports: countField(),
    totalExports: countField(),
    totalDependencies: countField(),
    codeQualityScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    healthScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    riskOverview: { type: riskOverviewSchema, required: true },
    testIndicator: { type: testIndicatorSchema, required: true },
    largeFiles: countField(),
    duplicateCodeIndicators: countField(),
    circularDependencyCount: countField(),
    unusedDependencyCount: {
      type: Number,
      min: 0,
      default: null,
      validate: {
        validator: (value) => value === null || Number.isInteger(value),
        message: "Unused dependency count must be a non-negative integer or null",
      },
    },
    metricsByFile: { type: [metricByFileSchema], default: [] },
    parserErrors: { type: [parserErrorSchema], default: [] },
    unresolvedImports: { type: [unresolvedImportSchema], default: [] },
    externalDependencies: {
      type: [{ type: String, trim: true, maxlength: 255 }],
      default: [],
    },
    scoreBreakdown: { type: scoreBreakdownSchema, required: true },
  },
  { timestamps: true }
);

analysisSchema.index({ projectId: 1, createdAt: -1 });

module.exports = mongoose.model("Analysis", analysisSchema);

