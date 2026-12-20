const multer = require("multer");

const errorHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof multer.MulterError) {
    const statusCode = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    const message =
      statusCode === 413
        ? "Uploaded file exceeds the 10 MB limit"
        : "Invalid multipart upload";
    return res.status(statusCode).json({ message });
  }

  if (Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ message: error.message });
  }

  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({ message: "Invalid request data" });
  }

  console.error("Unhandled API error:", error.name || "UnknownError");
  return res.status(500).json({ message: "Internal server error" });
};

module.exports = errorHandler;
