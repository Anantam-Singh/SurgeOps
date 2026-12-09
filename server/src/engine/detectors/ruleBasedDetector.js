const AppError = require("../../middleware/AppError");
const { getActiveConfig, effectiveThreshold } = require("../../config/thresholds");
const {
  MIN_BASELINE_SAMPLES,
  calculateCurrentDemand,
  calculateBaselineDemand,
  calculateSurgePercentage,
} = require("../velocity");

const STRATEGY_NAME = "rule_based_v1";

function deriveSeverity(surgePercentage, threshold) {
  const ratio = surgePercentage / threshold;

  if (ratio >= 2.5) return "critical";
  if (ratio >= 1.5) return "high";
  return "warning";
}

async function detectSurge({ orders, area, category, sku, windowMinutes, referenceTime = new Date() }) {
  const cfg = await getActiveConfig();
  const resolvedWindow = windowMinutes ?? cfg.defaults?.windowMinutes ?? 60;

  const { baseline, sampleSize } = calculateBaselineDemand({
    orders,
    category,
    sku,
    windowMinutes: resolvedWindow,
    referenceTime,
  });

  if (sampleSize < MIN_BASELINE_SAMPLES || baseline === null || baseline === 0) {
    throw new AppError(
      "INSUFFICIENT_BASELINE",
      `Not enough baseline history for area ${area._id} / category ${category} to detect a surge`,
      422
    );
  }

  const currentDemand = calculateCurrentDemand({
    orders,
    category,
    sku,
    windowMinutes: resolvedWindow,
    referenceTime,
  });

  const surgePercentage = calculateSurgePercentage(currentDemand, baseline);
  const threshold = effectiveThreshold(cfg, area, category);
  const surgeDetected = surgePercentage >= threshold;

  return {
    areaId: area._id,
    category,
    sku: sku ?? null,
    baselineDemand: baseline,
    currentDemand,
    surgePercentage,
    thresholdUsed: threshold,
    windowMinutes: resolvedWindow,
    severity: surgeDetected ? deriveSeverity(surgePercentage, threshold) : null,
    surgeDetected,
    detectorStrategy: STRATEGY_NAME,
  };
}

module.exports = {
  detectSurge,
  deriveSeverity,
};