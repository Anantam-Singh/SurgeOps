// Must load first: populates process.env from .env and validates required
// config before any other module reads it at require-time (e.g. jwt.js,
// modules/auth/passport.js).
const { PORT, validateEnv } = require("./config/env");
validateEnv();

const mongoose = require("mongoose");
const app = require("./app");
const connectDB = require("./config/db");
const { firstStart } = require("./firstStart");
const { startRecalibrationScheduler } = require("./engine/enrichers/scheduler");
const { startModelTrainingScheduler } = require("./engine/ml/trainingScheduler");
const { startAlertSweep } = require("./modules/integrations/inventory.service");
const demandForecastModel = require("./engine/ml/demandForecastModel");

let server;

const startServer = async () => {
  await connectDB();
  await firstStart(); // before Stockroom can call, so both don't create the same stores

  server = app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use. Stop the other process or set a different PORT.`);
    } else {
      console.error("HTTP server error:", err.message);
    }
    process.exit(1);
  });

  startRecalibrationScheduler();
  startModelTrainingScheduler();
  startAlertSweep();

  demandForecastModel
    .restoreOrTrain()
    .then((status) => console.log(`Demand forecast ready — sampleCount=${status.sampleCount}, trained ${status.lastTrainedAt?.toISOString() ?? "never"}`))
    .catch((err) => console.error("Initial demand forecast model training failed:", err.message));
};

// Drain in-flight requests and close the DB connection before exiting, so a
// deploy/restart doesn't sever open connections or leave the socket bound.
const shutdown = async (signal) => {
  console.log(`\n${signal} received — shutting down gracefully`);
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.close();
    console.log("Shutdown complete");
    process.exit(0);
  } catch (err) {
    console.error("Error during shutdown:", err.message);
    process.exit(1);
  }
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// A rejected promise or thrown error that escapes all handlers leaves the
// process in an undefined state — log it loudly rather than dying silently.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  process.exit(1);
});

startServer().catch((err) => {
  console.error("SurgeOps couldn't start:", err.message);
  process.exit(1);
});
