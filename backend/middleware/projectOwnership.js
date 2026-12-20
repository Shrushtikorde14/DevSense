const mongoose = require("mongoose");
const Project = require("../models/Project");

const requireOwnedProject = async (req, res, next) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid project ID" });
  }

  try {
    const project = await Project.findOne({
      _id: id,
      ownerId: req.user.userId,
    }).select("+deletionStatus");

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }
    if (project.deletionStatus !== "active") {
      return res.status(409).json({
        message:
          project.deletionStatus === "cleanup_failed"
            ? "Project cleanup is incomplete; retry project deletion"
            : "Project deletion is in progress",
      });
    }

    req.project = project;
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = requireOwnedProject;
