const Project = require("../models/Project");

const createProject = async (req, res) => {
  const { name, description = "" } = req.body || {};

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ message: "Project name is required" });
  }

  if (typeof description !== "string") {
    return res.status(400).json({ message: "Description must be a string" });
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
    return res.status(500).json({ message: "Project creation failed" });
  }
};

const getProjects = async (req, res) => {
  try {
    const projects = await Project.find({ ownerId: req.user.userId }).sort({
      createdAt: -1,
    });

    return res.json({ projects });
  } catch (error) {
    console.error("Project list error:", error.message);
    return res.status(500).json({ message: "Could not retrieve projects" });
  }
};

module.exports = { createProject, getProjects };
