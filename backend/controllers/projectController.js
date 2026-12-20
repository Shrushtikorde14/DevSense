
const Project = require("../models/Project");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const { cleanupProjectRecordsAndArchive } = require("../services/projectCleanupService");

const DELETION_LEASE_MS = 5 * 60 * 1000;

// Create project
const createProject = async (req, res) => {
  const { name, description = "" } = req.body || {};

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({
      message: "Project name is required",
    });
  }

  if (typeof description !== "string") {
    return res.status(400).json({
      message: "Description must be a string",
    });
  }

  if (name.trim().length > 100 || description.trim().length > 1000) {
    return res.status(400).json({
      message: "Project name or description exceeds the allowed length",
    });
  }

  try {
    const project = await Project.create({
      ownerId: req.user.userId,
      name: name.trim(),
      description: description.trim(),
    });

    return res.status(201).json({
      message: "Project created successfully",
      project,
    });
  } catch (error) {
    console.error("Project creation error:", error.message);
    return res.status(500).json({
      message: "Project creation failed",
    });
  }
};

// Get all projects
const getProjects = async (req, res) => {
  try {
    const projects = await Project.find({
      ownerId: req.user.userId,
    }).sort({ createdAt: -1 });

    return res.status(200).json({ projects });
  } catch (error) {
    console.error("Project list error:", error.message);
    return res.status(500).json({
      message: "Could not retrieve projects",
    });
  }
};

// Get one project
const getProjectById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }

    const project = await Project.findOne({
      _id: id,
      ownerId: req.user.userId,
    });

    if (!project) {
      return res.status(404).json({
        message: "Project not found",
      });
    }

    return res.status(200).json({ project });
  } catch (error) {
    console.error("Get project error:", error.message);
    return res.status(500).json({
      message: "Could not retrieve project",
    });
  }
};

// Delete project
const deleteProject = async (req, res) => {
  try {
    const { id } = req.params;
    const ownerId = req.user.userId;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }

    const staleDeletionBefore = new Date(Date.now() - DELETION_LEASE_MS);
    const deletionLeaseId = randomUUID();
    const project = await Project.findOneAndUpdate(
      {
        _id: id,
        ownerId,
        analysisStatus: { $ne: "processing" },
        $or: [
          { deletionStatus: { $in: ["active", "cleanup_failed"] } },
          { deletionStatus: { $exists: false } },
          {
            deletionStatus: "deleting",
            deletionStartedAt: { $lt: staleDeletionBefore },
          },
        ],
      },
      {
        $set: {
          deletionStatus: "deleting",
          deletionStartedAt: new Date(),
          deletionLeaseId,
        },
      },
      { new: true }
    ).select("+uploadedFilePath +deletionStatus +deletionLeaseId");

    if (!project) {
      const existingProject = await Project.findOne({ _id: id, ownerId }).select(
        "+deletionStatus"
      );
      if (!existingProject) {
        return res.status(404).json({ message: "Project not found" });
      }
      if (existingProject.analysisStatus === "processing") {
        return res.status(409).json({
          message: "Wait for repository analysis to finish before deleting the project",
        });
      }
      if (existingProject.deletionStatus === "deleting") {
        return res.status(409).json({
          message: "Project deletion is already in progress",
        });
      }
      return res.status(409).json({
        message: "Project deletion could not be started; retry the request",
      });
    }

    const heartbeat = setInterval(() => {
      Project.updateOne(
        { _id: id, ownerId, deletionStatus: "deleting", deletionLeaseId },
        { $set: { deletionStartedAt: new Date() } }
      ).then((result) => {
        if (result.matchedCount !== 1) clearInterval(heartbeat);
      }).catch((error) => {
        console.error("Could not renew the project deletion lease:", error.message);
      });
    }, Math.floor(DELETION_LEASE_MS / 3));
    heartbeat.unref();

    try {
      await cleanupProjectRecordsAndArchive(project);
      const deletion = await Project.deleteOne({
        _id: id,
        ownerId,
        deletionStatus: "deleting",
        deletionLeaseId,
      });
      if (deletion.deletedCount !== 1) {
        const remainingProject = await Project.findOne({ _id: id, ownerId }).select(
          "+deletionStatus"
        );
        if (!remainingProject) {
          return res.status(200).json({
            message: "Project deleted successfully",
          });
        }
        return res.status(409).json({
          message: "Project cleanup is being completed by another request",
        });
      }
    } catch (error) {
      try {
        const statusUpdate = await Project.updateOne(
          { _id: id, ownerId, deletionStatus: "deleting", deletionLeaseId },
          {
            $set: { deletionStatus: "cleanup_failed" },
            $unset: { deletionLeaseId: 1 },
          }
        );
        if (statusUpdate.matchedCount !== 1) {
          console.error("Could not record the incomplete project cleanup state");
        }
      } catch (statusError) {
        console.error("Could not record the incomplete project cleanup state:", statusError.message);
      }
      console.error("Project cleanup failed:", error.message);
      return res.status(500).json({
        message: "Project cleanup is incomplete. Retry deleting this project.",
      });
    } finally {
      clearInterval(heartbeat);
    }

    return res.status(200).json({
      message: "Project deleted successfully",
    });
  } catch (error) {
    console.error("Delete project error:", error.message);
    return res.status(500).json({
      message: "Could not delete project",
    });
  }
};

module.exports = {
  createProject,
  getProjects,
  getProjectById,
  deleteProject,
};
