const Project = require("../models/Project");
const upload = require("./uploadMiddleware");

const processUpload = (req, res, next) => {
  upload.single("file")(req, res, async (error) => {
    if (!error) return next();

    try {
      await Project.updateOne(
        {
          _id: req.project._id,
          ownerId: req.user.userId,
          analysisStatus: { $ne: "processing" },
          $or: [
            { deletionStatus: "active" },
            { deletionStatus: { $exists: false } },
          ],
        },
        { $set: { uploadStatus: "failed", analysisStatus: "failed" } }
      );
    } catch (statusError) {
      return next(statusError);
    }

    return next(error);
  });
};

module.exports = processUpload;
