const mongoose = require("mongoose");

const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Project = require("../models/Project");
const Review = require("../models/Review");
const { getChangeImpact } = require("../services/impactService");

const toFileTree = (fileMetrics) => {
  const root = { name: "", type: "directory", children: [] };

  for (const metric of fileMetrics) {
    const segments = metric.path.split("/");
    let current = root;

    segments.forEach((segment, index) => {
      const isFile = index === segments.length - 1;
      let child = current.children.find(
        (item) => item.name === segment && item.type === (isFile ? "file" : "directory")
      );

      if (!child) {
        child = isFile
          ? { name: segment, type: "file", path: metric.path }
          : { name: segment, type: "directory", children: [] };
        current.children.push(child);
      }

      if (!isFile) current = child;
    });
  }

  const sortTree = (node) => {
    if (node.type !== "directory") return;
    node.children.sort((left, right) => {
      if (left.type !== right.type) return left.type === "directory" ? -1 : 1;
      return left.name.localeCompare(right.name);
    });
    node.children.forEach(sortTree);
  };
  sortTree(root);

  return root.children;
};

const listAnalyses = async (req, res, next) => {
  try {
    const analyses = await Analysis.find({ projectId: req.project._id })
      .select(
        "source totalFiles totalLines totalImports totalExports totalDependencies codeQualityScore healthScore riskOverview testIndicator largeFiles duplicateCodeIndicators circularDependencyCount unusedDependencyCount scoreBreakdown createdAt"
      )
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.json({ analyses });
  } catch (error) {
    return next(error);
  }
};

const getAnalysis = async (req, res, next) => {
  const { analysisId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(analysisId)) {
    return res.status(400).json({ message: "Invalid analysis ID" });
  }

  try {
    const analysis = await Analysis.findOne({
      _id: analysisId,
      projectId: req.project._id,
    }).lean();

    if (!analysis) {
      return res.status(404).json({ message: "Analysis not found" });
    }

    return res.json({
      analysis: {
        ...analysis,
        fileTree: toFileTree(analysis.metricsByFile),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const getDependencies = async (req, res, next) => {
  const { analysisId } = req.query;

  try {
    let analysis;
    if (analysisId !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(analysisId)) {
        return res.status(400).json({ message: "Invalid analysis ID" });
      }
      analysis = await Analysis.findOne({
        _id: analysisId,
        projectId: req.project._id,
      }).select("_id");
    } else {
      analysis = await Analysis.findOne({ projectId: req.project._id })
        .sort({ createdAt: -1 })
        .select("_id");
    }

    if (!analysis) {
      return res.status(404).json({ message: "Analysis not found" });
    }

    const graph = await Dependency.findOne({
      projectId: req.project._id,
      analysisId: analysis._id,
    }).lean();
    if (!graph) {
      return res.status(404).json({ message: "Dependency graph not found" });
    }

    return res.json({ graph });
  } catch (error) {
    return next(error);
  }
};

const getReviews = async (req, res, next) => {
  const { analysisId, severity, fileName } = req.query;
  const query = { projectId: req.project._id };

  if (analysisId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(analysisId)) {
      return res.status(400).json({ message: "Invalid analysis ID" });
    }
    query.analysisId = analysisId;
  }
  if (severity !== undefined) {
    if (!["high", "medium", "low"].includes(severity)) {
      return res.status(400).json({ message: "Invalid severity filter" });
    }
    query.severity = severity;
  }
  if (fileName !== undefined) {
    if (typeof fileName !== "string" || fileName.length > 512) {
      return res.status(400).json({ message: "Invalid file name filter" });
    }
    query.fileName = fileName;
  }

  try {
    const reviews = await Review.find(query)
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return res.json({ reviews });
  } catch (error) {
    return next(error);
  }
};

const getImpact = async (req, res, next) => {
  const { analysisId } = req.params;
  const selectedFile = req.query.file;

  if (!mongoose.Types.ObjectId.isValid(analysisId)) {
    return res.status(400).json({ message: "Invalid analysis ID" });
  }
  if (typeof selectedFile !== "string" || !selectedFile || selectedFile.length > 512) {
    return res.status(400).json({ message: "Provide a valid file query parameter" });
  }

  try {
    const analysis = await Analysis.findById(analysisId).select("projectId");
    if (!analysis) {
      return res.status(404).json({ message: "Analysis not found" });
    }

    const project = await Project.findOne({
      _id: analysis.projectId,
      ownerId: req.user.userId,
    }).select("_id");
    if (!project) {
      return res.status(404).json({ message: "Analysis not found" });
    }

    const graph = await Dependency.findOne({
      projectId: project._id,
      analysisId: analysis._id,
    }).lean();
    if (!graph) {
      return res.status(404).json({ message: "Dependency graph not found" });
    }

    const impact = getChangeImpact(graph, selectedFile);
    if (!impact) {
      return res.status(404).json({ message: "File not found in this analysis" });
    }

    return res.json({ impact });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getAnalysis,
  getDependencies,
  getImpact,
  getReviews,
  listAnalyses,
};
