const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");
const { removeUploadedArchiveForJob } = require("./uploadStorageService");

const ANALYSIS_LEASE_MS = 5 * 60 * 1000;

const recoverStaleAnalyses = async (now = new Date()) => {
  const staleBefore = new Date(now.getTime() - ANALYSIS_LEASE_MS);
  const staleJobFilter = {
    analysisStatus: "processing",
    $or: [
      { analysisHeartbeatAt: { $lt: staleBefore } },
      {
        analysisHeartbeatAt: null,
        updatedAt: { $lt: staleBefore },
      },
    ],
  };
  const projects = await Project.find({
    $or: [{ analysisCleanupPending: true }, staleJobFilter],
  })
    .select("_id ownerId updatedAt +analysisJobId +analysisCleanupPending")
    .lean();

  let recovered = 0;
  let failed = 0;
  for (const project of projects) {
    let jobId = project.analysisJobId;
    if (!project.analysisCleanupPending) {
      const claim = await Project.updateOne(
        {
          _id: project._id,
          ownerId: project.ownerId,
          ...staleJobFilter,
          analysisJobId: jobId || null,
        },
        {
          $set: {
            uploadStatus: "failed",
            analysisStatus: "failed",
            analysisCleanupPending: true,
          },
        }
      );
      if (claim.matchedCount !== 1) continue;
    }

    try {
      if (jobId) {
        await Review.deleteMany({ analysisJobId: jobId });
        await Dependency.deleteMany({ analysisJobId: jobId });
        await Analysis.deleteMany({ analysisJobId: jobId });
        await removeUploadedArchiveForJob(jobId);
      }

      const completion = await Project.updateOne(
        {
          _id: project._id,
          ownerId: project.ownerId,
          analysisCleanupPending: true,
          analysisJobId: jobId || null,
        },
        {
          $unset: {
            analysisJobId: 1,
            analysisHeartbeatAt: 1,
            analysisCleanupPending: 1,
          },
        }
      );
      if (completion.matchedCount === 1) recovered += 1;
    } catch (error) {
      failed += 1;
      console.error(
        `Could not recover stale analysis for project ${project._id}:`,
        error.name || "CleanupError"
      );
    }
  }

  return { recovered, failed };
};

module.exports = { ANALYSIS_LEASE_MS, recoverStaleAnalyses };
