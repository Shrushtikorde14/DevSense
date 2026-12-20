
const mongoose = require("mongoose");

const nodeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 512 },
    fileName: { type: String, required: true, trim: true, maxlength: 512 },
  },
  { _id: false }
);

const edgeSchema = new mongoose.Schema(
  {
    source: { type: String, required: true, trim: true, maxlength: 512 },
    target: { type: String, required: true, trim: true, maxlength: 512 },
  },
  { _id: false }
);

const countField = () => ({
  type: Number,
  required: true,
  default: 0,
  min: 0,
  validate: {
    validator: Number.isInteger,
    message: "Value must be a non-negative integer",
  },
});

const dependencySchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    analysisId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Analysis",
      required: true,
      unique: true,
    },
    nodes: {
      type: [nodeSchema],
      default: [],
      validate: {
        validator(nodes) {
          const ids = nodes.map((node) => node.id);
          return new Set(ids).size === ids.length;
        },
        message: "Dependency node IDs must be unique",
      },
    },
    edges: { type: [edgeSchema], default: [] },
    circularDependencies: {
      type: [[{ type: String, trim: true, maxlength: 512 }]],
      default: [],
    },
    totalNodes: countField(),
    totalEdges: countField(),
  },
  { timestamps: true }
);

dependencySchema.pre("validate", function () {
  this.totalNodes = this.nodes.length;
  this.totalEdges = this.edges.length;

  const nodeIds = new Set(this.nodes.map((node) => node.id));
  this.edges.forEach((edge, index) => {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      this.invalidate(
        `edges.${index}`,
        "Dependency edge endpoints must reference existing nodes"
      );
    }
  });

  this.circularDependencies.forEach((cycle, index) => {
    if (cycle.some((nodeId) => !nodeIds.has(nodeId))) {
      this.invalidate(
        `circularDependencies.${index}`,
        "Circular dependency paths must reference existing nodes"
      );
    }
  });
});

module.exports = mongoose.model("Dependency", dependencySchema);
