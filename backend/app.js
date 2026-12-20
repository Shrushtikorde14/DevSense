const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const authRoutes = require("./routes/authRoutes");
const projectRoutes = require("./routes/projectRoutes");
const analysisRoutes = require("./routes/analysisRoutes");
const errorHandler = require("./middleware/errorHandler");

const createApp = (trustedOrigins) => {
  if (!Array.isArray(trustedOrigins) || trustedOrigins.length === 0) {
    throw new Error("At least one trusted frontend origin is required");
  }

  const app = express();
  app.use(helmet());
  app.use(cors({ origin: trustedOrigins }));
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/projects", projectRoutes);
  app.use("/api/analysis", analysisRoutes);

  app.get("/", (_req, res) => {
    res.json({
      message: "Welcome to DevSense API",
      status: "Running",
    });
  });

  app.use(errorHandler);
  return app;
};

module.exports = createApp;
