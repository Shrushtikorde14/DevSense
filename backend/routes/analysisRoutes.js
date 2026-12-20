const express = require("express");
const { getImpact } = require("../controllers/analysisController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/:analysisId/impact", authMiddleware, getImpact);

module.exports = router;
