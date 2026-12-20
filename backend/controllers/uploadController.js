const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");
const { extractRepositoryArchive } = require("../services/archiveService");
const { analyzeRepository } = require("../services/analysisService");
const {
  removeUploadedArchive,
  saveUploadedArchive,
} = require("../services/uploadStorageService");

const safeArchiveName = (originalName) => {
  const baseName = originalName.replace(/\\/g, "/").split("/").pop();
  const safeName = baseName.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255);
  return safeName || "repository.zip";
};

const ANALYSIS_HEARTBEAT_MS = 30 * 1000;

const markProjectFailed = async (projectId, ownerId, analysisJobId, cleanupPending) => {
  try {
    const result = await Project.updateOne(
      {
        _id: projectId,
        ownerId,
        analysisStatus: "processing",
        analysisJobId,
      },
      cleanupPending
        ? {
            $set: {
              uploadStatus: "failed",
              analysisStatus: "failed",
              analysisCleanupPending: true,
            },
          }
        : {
            $set: { uploadStatus: "failed", analysisStatus: "failed" },
            $unset: { analysisJobId: 1, analysisHeartbeatAt: 1 },
          }
    );
    return result.matchedCount === 1 ? "updated" : "not-owned";
  } catch (error) {
    console.error(
      "Could not update failed analysis status:",
      error.name || "DatabaseError"
    );
    return "error";
  }
};

const removeAnalysisRecords = async (analysisId) => {
  await Review.deleteMany({ analysisId });
  await Dependency.deleteMany({ analysisId });
  await Analysis.deleteOne({ _id: analysisId });
};

const persistAnalysis = async (projectId, result, analysisJobId) => {
  let analysis;
  try {
    analysis = await Analysis.create({
      ...result.analysis,
      analysisJobId,
    });
    await Dependency.create({
      ...result.graph,
      analysisId: analysis._id,
      analysisJobId,
    });

    if (result.findings.length) {
      await Review.insertMany(
        result.findings.map((finding) => ({
          projectId,
          analysisId: analysis._id,
          analysisJobId,
          ...finding,
        }))
      );
    }

    return analysis;
  } catch (error) {
    if (analysis) {
      try {
        await removeAnalysisRecords(analysis._id);
      } catch (cleanupError) {
        error.cleanupFailed = true;
        console.error(
          "Could not roll back incomplete analysis:",
          cleanupError.name || "DatabaseError"
        );
      }
    }
    throw error;
  }
};

const uploadAndAnalyze = async (req, res) => {
  if (!req.file) {
    await Project.updateOne(
      {
        _id: req.project._id,
        ownerId: req.user.userId,
        analysisStatus: { $ne: "processing" },
        $or: [
          { deletionStatus: "active" },
          { deletionStatus: { $exists: false } },
        ],
      },
      { $set: { uploadStatus: "failed", analysisStatus: "failed" } }
    );
    return res.status(400).json({ message: "Choose a ZIP archive to upload" });
  }

  const projectId = req.project._id;
  const ownerId = req.user.userId;
  const analysisJobId = randomUUID();
  const archiveName = safeArchiveName(req.file.originalname);
  let workspace;
  let persistedAnalysisId;
  let storedArchive;
  let previousArchivePath;
  let archiveSaveStarted = false;
  let heartbeat;

  try {
    const existingProject = await Project.findOne({ _id: projectId, ownerId })
      .select("+uploadedFilePath");
    if (!existingProject) {
      return res.status(404).json({ message: "Project not found" });
    }
    previousArchivePath = existingProject.uploadedFilePath;

    const processingUpdate = await Project.updateOne(
      {
        _id: projectId,
        ownerId,
        analysisStatus: { $ne: "processing" },
        analysisCleanupPending: { $ne: true },
        $or: [
          { deletionStatus: "active" },
          { deletionStatus: { $exists: false } },
        ],
      },
      {
        $set: {
          uploadStatus: "pending",
          analysisStatus: "processing",
          analysisJobId,
          analysisHeartbeatAt: new Date(),
        },
      }
    );
    if (processingUpdate.matchedCount !== 1) {
      return res.status(409).json({
        message: "An upload is already processing or cleanup is pending",
      });
    }

    heartbeat = setInterval(() => {
      Project.updateOne(
        {
          _id: projectId,
          ownerId,
          analysisStatus: "processing",
          analysisJobId,
        },
        { $set: { analysisHeartbeatAt: new Date() } }
      )
        .then((result) => {
          if (result.matchedCount !== 1) clearInterval(heartbeat);
        })
        .catch((error) => {
          console.error(
            "Could not renew the repository analysis lease:",
            error.name || "DatabaseError"
          );
        });
    }, ANALYSIS_HEARTBEAT_MS);
    heartbeat.unref();

    workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-analysis-"));
    await extractRepositoryArchive(req.file.buffer, workspace);

    const result = await analyzeRepository({
      rootDirectory: workspace,
      archiveName,
      projectId,
    });
    const activeJob = await Project.exists({
      _id: projectId,
      ownerId,
      analysisStatus: "processing",
      analysisJobId,
    });
    if (!activeJob) {
      const error = new Error("Repository analysis lease expired; retry the upload");
      error.statusCode = 409;
      throw error;
    }

    const analysis = await persistAnalysis(projectId, result, analysisJobId);
    persistedAnalysisId = analysis._id;
    archiveSaveStarted = true;
    storedArchive = await saveUploadedArchive(req.file.buffer, analysisJobId);
    const activeJobBeforeReplace = await Project.exists({
      _id: projectId,
      ownerId,
      analysisStatus: "processing",
      analysisJobId,
    });
    if (!activeJobBeforeReplace) {
      const error = new Error("Repository analysis lease expired; retry the upload");
      error.statusCode = 409;
      throw error;
    }
    if (previousArchivePath && previousArchivePath !== storedArchive.filePath) {
      await removeUploadedArchive(previousArchivePath);
    }
    const uploadedAt = new Date();

    const completedUpdate = await Project.updateOne(
      {
        _id: projectId,
        ownerId,
        analysisStatus: "processing",
        analysisJobId,
      },
      {
        $set: {
          originalFileName: archiveName,
          storedFileName: storedArchive.storedFileName,
          uploadSizeBytes: req.file.size,
          uploadedAt,
          uploadedFilePath: storedArchive.filePath,
          uploadStatus: "uploaded",
          analysisStatus: "completed",
        },
        $unset: { analysisJobId: 1, analysisHeartbeatAt: 1 },
      }
    );
    if (completedUpdate.matchedCount !== 1) {
      const error = new Error("Repository analysis lease expired; retry the upload");
      error.statusCode = 409;
      throw error;
    }

    return res.status(201).json({
      message: "Repository analyzed successfully",
      analysisId: analysis._id,
      upload: {
        originalFileName: archiveName,
        storedFileName: storedArchive.storedFileName,
        sizeBytes: req.file.size,
        uploadedAt,
      },
      summary: {
        totalFiles: analysis.totalFiles,
        totalLines: analysis.totalLines,
        totalImports: analysis.totalImports,
        totalExports: analysis.totalExports,
        totalDependencies: analysis.totalDependencies,
        codeQualityScore: analysis.codeQualityScore,
        healthScore: analysis.healthScore,
        circularDependencyCount: analysis.circularDependencyCount,
        riskOverview: analysis.riskOverview,
      },
      scoreBreakdown: analysis.scoreBreakdown,
      parserErrors: analysis.parserErrors,
      findingCount: result.findings.length,
    });
  } catch (error) {
    let cleanupFailed = Boolean(
      error.cleanupFailed || (archiveSaveStarted && !storedArchive)
    );
    if (storedArchive) {
      try {
        await removeUploadedArchive(storedArchive.filePath);
      } catch (cleanupError) {
        cleanupFailed = true;
        console.error(
          "Could not remove failed upload archive:",
          cleanupError.name || "FilesystemError"
        );
      }
    }
    if (persistedAnalysisId) {
      try {
        await removeAnalysisRecords(persistedAnalysisId);
      } catch (cleanupError) {
        cleanupFailed = true;
        console.error(
          "Could not remove incomplete analysis:",
          cleanupError.name || "DatabaseError"
        );
      }
    }
    const failureState = await markProjectFailed(
      projectId,
      ownerId,
      analysisJobId,
      cleanupFailed
    );
    if (!error.statusCode || error.statusCode >= 500) {
      console.error(
        `Analysis failed for project ${projectId}:`,
        error.name || "AnalysisError"
      );
    }

    const incompleteCleanup = cleanupFailed || failureState === "error";
    return res.status(
      incompleteCleanup ? 500 : error.statusCode || 500
    ).json({
      message: incompleteCleanup
        ? "Upload failed and cleanup is pending. Retry later."
        : error.statusCode
          ? error.message
          : "Repository analysis failed",
    });
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (workspace) {
      try {
        await fs.rm(workspace, { recursive: true, force: true });
      } catch (error) {
        console.error(
          "Could not remove temporary analysis workspace:",
          error.name || "FilesystemError"
        );
      }
    }
  }
};

const getUploadStatus = (req, res) => {
  const { project } = req;

  return res.json({
    projectId: project._id,
    uploadStatus: project.uploadStatus,
    analysisStatus: project.analysisStatus,
    originalFileName: project.originalFileName,
    storedFileName: project.storedFileName,
    uploadSizeBytes: project.uploadSizeBytes,
    uploadedAt: project.uploadedAt,
  });
};

module.exports = { getUploadStatus, uploadAndAnalyze };
