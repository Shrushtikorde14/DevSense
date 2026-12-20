const Analysis = require("../models/Analysis");
const Dependency = require("../models/Dependency");
const Review = require("../models/Review");
const uploadStorageService = require("./uploadStorageService");

const cleanupProjectRecordsAndArchive = async (project) => {
  const projectId = project._id;
  const analyses = await Analysis.find({ projectId }).select("_id").lean();
  const analysisIds = analyses.map((analysis) => analysis._id);

  await Dependency.deleteMany({ projectId });
  await Review.deleteMany({ projectId });
  await Analysis.deleteMany({ projectId, _id: { $in: analysisIds } });

  if (project.uploadedFilePath) {
    await uploadStorageService.removeUploadedArchive(project.uploadedFilePath);
  }
};

module.exports = { cleanupProjectRecordsAndArchive };
