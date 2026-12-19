const express = require("express");
const router = express.Router();

const {
  createProject,
  getProjects,
  getProjectById,
  deleteProject
} = require("../controllers/projectController");

const authMiddleware = require("../middleware/authMiddleware");

router.post("/", authMiddleware, createProject);

router.get("/", authMiddleware, getProjects);

router.get("/:id", authMiddleware, getProjectById);

router.delete("/:id", authMiddleware, deleteProject);

module.exports = router;