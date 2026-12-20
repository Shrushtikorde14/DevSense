
const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    analysisJobId: { type: String, select: false, index: true },
    analysisId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Analysis",
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 512,
    },
    issueType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    severity: {
      type: String,
      enum: ["high", "medium", "low"],
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    recommendation: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    lineNumber: {
      type: Number,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Line number must be a positive integer",
      },
    },
  },
  { timestamps: true }
);

reviewSchema.index({ projectId: 1, severity: 1, createdAt: -1 });
reviewSchema.index({ projectId: 1, fileName: 1, createdAt: -1 });
reviewSchema.index({ analysisId: 1 });

module.exports = mongoose.model("Review", reviewSchema);
