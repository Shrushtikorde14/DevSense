const mongoose = require("mongoose");

const projectSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    originalFileName: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },
    storedFileName: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },
    uploadSizeBytes: {
      type: Number,
      min: 0,
      default: null,
      validate: {
        validator: (value) => value === null || Number.isInteger(value),
        message: "Upload size must be a non-negative integer or null",
      },
    },
    uploadedAt: {
      type: Date,
      default: null,
    },
    uploadedFilePath: {
      type: String,
      trim: true,
      maxlength: 1024,
      default: null,
      select: false,
    },
    uploadStatus: {
      type: String,
      enum: ["pending", "uploaded", "failed"],
      default: "pending",
      required: true,
    },
    analysisStatus: {
      type: String,
      enum: ["pending", "processing", "completed", "failed"],
      default: "pending",
      required: true,
    },
    analysisJobId: {
      type: String,
      default: null,
      select: false,
    },
    analysisHeartbeatAt: {
      type: Date,
      default: null,
      select: false,
    },
    analysisCleanupPending: {
      type: Boolean,
      default: false,
      select: false,
    },
    deletionStatus: {
      type: String,
      enum: ["active", "deleting", "cleanup_failed"],
      default: "active",
      select: false,
      required: true,
    },
    deletionStartedAt: {
      type: Date,
      default: null,
      select: false,
    },
    deletionLeaseId: {
      type: String,
      default: null,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_document, value) => {
        delete value.uploadedFilePath;
        delete value.deletionStatus;
        delete value.deletionStartedAt;
        delete value.deletionLeaseId;
        delete value.analysisJobId;
        delete value.analysisHeartbeatAt;
        delete value.analysisCleanupPending;
        return value;
      },
    },
    toObject: {
      transform: (_document, value) => {
        delete value.uploadedFilePath;
        delete value.deletionStatus;
        delete value.deletionStartedAt;
        delete value.deletionLeaseId;
        delete value.analysisJobId;
        delete value.analysisHeartbeatAt;
        delete value.analysisCleanupPending;
        return value;
      },
    },
  }
);

module.exports = mongoose.model("Project", projectSchema);