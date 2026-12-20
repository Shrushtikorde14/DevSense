
require("dotenv").config();

const connectDB = require("./config/db");
const createApp = require("./app");
const { validateSecurityConfig } = require("./config/securityConfig");
const { recoverStaleAnalyses } = require("./services/analysisRecoveryService");

const securityConfig = validateSecurityConfig(process.env);
const app = createApp(securityConfig.frontendOrigins);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  try {
    const result = await recoverStaleAnalyses();
    if (result.recovered || result.failed) {
      console.info(
        `Stale analysis recovery: ${result.recovered} recovered, ${result.failed} pending cleanup`
      );
    }
  } catch (error) {
    console.error(
      "Initial stale analysis recovery failed:",
      error.name || "RecoveryError"
    );
  }

  const recoveryTimer = setInterval(() => {
    recoverStaleAnalyses()
      .then((result) => {
        if (result.recovered || result.failed) {
          console.info(
            `Stale analysis recovery: ${result.recovered} recovered, ${result.failed} pending cleanup`
          );
        }
      })
      .catch((error) => {
        console.error(
          "Scheduled stale analysis recovery failed:",
          error.name || "RecoveryError"
        );
      });
  }, 60 * 1000);
  recoveryTimer.unref();

  app.listen(PORT, () => {
    console.log(`DevSense server running on port ${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("API startup failed:", error.message);
  process.exitCode = 1;
});
