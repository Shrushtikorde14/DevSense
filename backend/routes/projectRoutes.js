const express = require("express");
const router = express.Router();

const {
  createProject,
  getProjects,
  getProjectById,
  deleteProject,
} = require("../controllers/projectController");
const {
  getAnalysis,
  getDependencies,
  getReviews,
  listAnalyses,
} = require("../controllers/analysisController");
const {
  getUploadStatus,
  uploadAndAnalyze,
} = require("../controllers/uploadController");
const authMiddleware = require("../middleware/authMiddleware");
const requireOwnedProject = require("../middleware/projectOwnership");
const processUpload = require("../middleware/processUpload");
const { rateLimit } = require("express-rate-limit");

const uploadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many repository uploads; try again later" },
});

router.post("/", authMiddleware, createProject);
router.get("/", authMiddleware, getProjects);
router.post(
  "/:id/upload",
  authMiddleware,
  uploadRateLimit,
  requireOwnedProject,
  processUpload,
  uploadAndAnalyze
);
router.get(
  "/:id/upload-status",
  authMiddleware,
  requireOwnedProject,
  getUploadStatus
);
router.get("/:id/analysis", authMiddleware, requireOwnedProject, listAnalyses);
router.get(
  "/:id/analysis/:analysisId",
  authMiddleware,
  requireOwnedProject,
  getAnalysis
);
router.get(
  "/:id/dependencies",
  authMiddleware,
  requireOwnedProject,
  getDependencies
);
router.get("/:id/reviews", authMiddleware, requireOwnedProject, getReviews);
router.get("/:id", authMiddleware, getProjectById);
router.delete("/:id", authMiddleware, deleteProject);

module.exports = router;