const cron = require("node-cron");
const demandForecastModel = require("./demandForecastModel");

const CRON_SCHEDULE = process.env.RECALIBRATION_CRON || "*/30 * * * *";

function startModelTrainingScheduler() {
  console.log(`ML training scheduler starting — running on schedule: ${CRON_SCHEDULE}`);

  cron.schedule(CRON_SCHEDULE, async () => {
    const startedAt = new Date().toISOString();
    try {
      const status = await demandForecastModel.trainFromDatabase();
      console.log(`[${startedAt}] Demand forecast model retrained — sampleCount=${status.sampleCount}`);
    } catch (err) {
      console.error(`[${startedAt}] Demand forecast model retrain failed:`, err.message);
    }
  });
}

module.exports = { startModelTrainingScheduler };
