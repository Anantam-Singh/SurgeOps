/**
 * trainedDetector.js
 * Turns the surge model's reading of a store into an alert: is it one, and how
 * serious. Same result shape as the rule in ruleBasedDetector.js.
 */

const { readSurge, SURGE_MODEL_VERSION } = require("../ml/surgeModel");
const { effectiveThreshold } = require("../../config/thresholds");
const { calculateSurgePercentage } = require("../velocity");
const { deriveSeverity, QUIET_HOUR_BASELINE } = require("./ruleBasedDetector");

const STANDARD_THRESHOLD = 50; // the surge size the model was taught, in %

/** A store set to low sensitivity, or a category with a high threshold, needs more certainty for an alert. */
function strictnessOf(cfg, area, category) {
  return effectiveThreshold(cfg, { config: area.config }, category) / STANDARD_THRESHOLD;
}

/** @param {object} reading from networkReader.js */
function detectWithModel({ reading, area, category, cfg }) {
  const { chance, needed, surging, sure } = readSurge(reading.inputs, { strictness: strictnessOf(cfg, area, category) });
  const baselineDemand = Math.max(reading.normal, QUIET_HOUR_BASELINE);
  const surgePercentage = calculateSurgePercentage(reading.sold, baselineDemand);
  const thresholdUsed = effectiveThreshold(cfg, area, category);
  // High and critical raise prices and lower order limits in the shop, so they
  // need a surge that is near certain. A doubtful one still gets stock moving.
  const severity = sure ? deriveSeverity(surgePercentage, thresholdUsed) : "warning";
  return {
    areaId: area._id,
    category,
    sku: null,
    baselineDemand,
    currentDemand: reading.sold,
    surgePercentage,
    thresholdUsed,
    windowMinutes: 60,
    chance,
    chanceNeeded: needed,
    severity: surging ? severity : null,
    surgeDetected: surging,
    detectorStrategy: SURGE_MODEL_VERSION,
  };
}

module.exports = { detectWithModel, strictnessOf };
