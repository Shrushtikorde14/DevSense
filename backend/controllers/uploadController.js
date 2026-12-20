const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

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

const markProjectFailed = async (projectId, ownerId) => {
  try {
    await Project.updateOne(
      { _id: projectId, ownerId },
      { $set: { uploadStatus: "failed", analysisStatus: "failed" } }
    );
  } catch (error) {
    console.error("Could not update failed analysis status:", error.message);
  }
};

const removeAnalysisRecords = async (analysisId) => {
  await Promise.all([
    Review.deleteMany({ analysisId }),
    Dependency.deleteMany({ analysisId }),
    Analysis.deleteOne({ _id: analysisId }),
  ]);
};

const persistAnalysis = async (projectId, result) => {
  let analysis;
  try {
    analysis = await Analysis.create(result.analysis);
    await Dependency.create({
      ...result.graph,
      analysisId: analysis._id,
    });

    if (result.findings.length) {
      await Review.insertMany(
        result.findings.map((finding) => ({
          projectId,
          analysisId: analysis._id,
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
        console.error("Could not roll back incomplete analysis:", cleanupError.message);
      }
    }
    throw error;
  }
};

const uploadAndAnalyze = async (req, res) => {
  if (!req.file) {
    await Project.updateOne(
      { _id: req.project._id, ownerId: req.user.userId },
      { $set: { uploadStatus: "failed" } }
    );
    return res.status(400).json({ message: "Choose a ZIP archive to upload" });
  }

  const projectId = req.project._id;
  const ownerId = req.user.userId;
  const archiveName = safeArchiveName(req.file.originalname);
  let workspace;
  let persistedAnalysisId;
  let storedArchive;
  let previousArchivePath;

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
        $or: [
          { deletionStatus: "active" },
          { deletionStatus: { $exists: false } },
        ],
      },
      { $set: { uploadStatus: "pending", analysisStatus: "processing" } }
    );
    if (processingUpdate.matchedCount !== 1) {
      return res.status(409).json({ message: "An upload is already processing" });
    }

    workspace = await fs.mkdtemp(path.join(os.tmpdir(), "devsense-analysis-"));
    await extractRepositoryArchive(req.file.buffer, workspace);

    const result = await analyzeRepository({
      rootDirectory: workspace,
      archiveName,
      projectId,
    });
    const analysis = await persistAnalysis(projectId, result);
    persistedAnalysisId = analysis._id;
    storedArchive = await saveUploadedArchive(req.file.buffer);
    const uploadedAt = new Date();

    const completedUpdate = await Project.updateOne(
      { _id: projectId, ownerId },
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
      }
    );
    if (completedUpdate.matchedCount !== 1) {
      const error = new Error("Project not found");
      error.statusCode = 404;
      throw error;
    }

    if (previousArchivePath && previousArchivePath !== storedArchive.filePath) {
      try {
        await removeUploadedArchive(previousArchivePath);
      } catch (error) {
        console.error("Could not remove the previous project archive:", error.message);
      }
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
    if (storedArchive) {
      try {
        await removeUploadedArchive(storedArchive.filePath);
      } catch (cleanupError) {
        console.error("Could not remove failed upload archive:", cleanupError.message);
      }
    }
    if (persistedAnalysisId) {
      try {
        await removeAnalysisRecords(persistedAnalysisId);
      } catch (cleanupError) {
        console.error("Could not remove incomplete analysis:", cleanupError.message);
      }
    }
    await markProjectFailed(projectId, ownerId);
    if (!error.statusCode || error.statusCode >= 500) {
      console.error(`Analysis failed for project ${projectId}:`, error.message);
    }

    return res.status(error.statusCode || 500).json({
      message: error.statusCode
        ? error.message
        : "Repository analysis failed",
    });
  } finally {
    if (workspace) {
      try {
        await fs.rm(workspace, { recursive: true, force: true });
      } catch (error) {
        console.error("Could not remove temporary analysis workspace:", error.message);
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
