const cron = require("node-cron");
const { recalibrateAllAreas } = require("./recalibrate");

const CRON_SCHEDULE = process.env.RECALIBRATION_CRON || "*/30 * * * *";

function startRecalibrationScheduler() {
  console.log(`Recalibration scheduler starting — running on schedule: ${CRON_SCHEDULE}`);

  cron.schedule(CRON_SCHEDULE, async () => {
    const startedAt = new Date().toISOString();
    try {
      const areas = await recalibrateAllAreas();
      console.log(`[${startedAt}] Recalibration complete for ${areas.length} areas`);
    } catch (err) {
      console.error(`[${startedAt}] Recalibration failed:`, err.message);
    }
  });
}

module.exports = { startRecalibrationScheduler };