const AppError = require("../../middleware/AppError");
const { getActiveConfig, effectiveThreshold } = require("../../config/thresholds");
const {
  MIN_BASELINE_SAMPLES,
  calculateCurrentDemand,
  calculateBaselineDemand,
  calculateSurgePercentage,
  calculateSurgeZScore,
} = require("../velocity");

const STRATEGY_NAME = "rule_based_v2";

// A surge must be BOTH large (surge % >= threshold, the spec's rule) AND
// unlikely to be random noise (>= this many standard deviations above normal).
// The significance can come from the latest window alone or, for a surge that
// has been building, from the latest two windows together: at a small store
// one hour of +80% is indistinguishable from noise, two in a row usually isn't.
// Tuned with `npm run eval` on practice seeds (see eval/): with the weekend-
// aware baseline and the two-window check, z >= 2.5 gave the best balance.
// Overridable via config defaults.minZScore.
const DEFAULT_MIN_Z_SCORE = 2.5;
const SUSTAINED_WINDOWS = 2;
// Normal level assumed for an hour in which a store usually sells nothing (the
// middle of the night). Without it a rush at such an hour could never raise an
// alert, because no percentage can be worked out from zero. At 2 units it takes
// about 7 within the hour, so one ordinary basket isn't mistaken for a surge.
const QUIET_HOUR_BASELINE = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What the detector counts as normal: the usual demand, but at least
 * QUIET_HOUR_BASELINE for each hourly window, once the store has a sales
 * history. null or 0 means there is nothing to compare with yet.
 */
function normalLevel(usual, history, windows = 1) {
  const least = QUIET_HOUR_BASELINE * windows;
  return usual !== null && usual < least && hasSalesHistory(history) ? least : usual;
}

/** True if the store sold this category at any time before the last 24 hours. */
function hasSalesHistory({ orders, category, sku, referenceTime = new Date() }) {
  const before = referenceTime.getTime() - DAY_MS;
  return orders.some((o) => o.placedAt < before && o.items.some((i) => i.category === category && (!sku || i.sku === sku)));
}

function deriveSeverity(surgePercentage, threshold) {
  const ratio = surgePercentage / threshold;

  if (ratio >= 2.5) return "critical";
  if (ratio >= 1.5) return "high";
  return "warning";
}

/**
 * @param {number} [params.weekendFactor] - weekend ÷ weekday demand for this
 *   store/category (engine/velocity.js computeWeekendFactors); 1 = no adjustment.
 *   Orders must cover the lookback days plus SUSTAINED_WINDOWS windows.
 */
async function detectSurge({ orders, area, category, sku, windowMinutes, referenceTime = new Date(), weekendFactor = 1 }) {
  const cfg = await getActiveConfig();
  const resolvedWindow = windowMinutes ?? cfg.defaults?.windowMinutes ?? 60;

  const { baseline: usual, sampleSize } = calculateBaselineDemand({
    orders,
    category,
    sku,
    windowMinutes: resolvedWindow,
    referenceTime,
    weekendFactor,
  });

  const history = { orders, category, sku, referenceTime };
  const baseline = normalLevel(usual, history);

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
  const zScore = calculateSurgeZScore(currentDemand, baseline, sampleSize);
  const minZScore = cfg.defaults?.minZScore ?? DEFAULT_MIN_Z_SCORE;

  let confirmedBy = null;
  let sustainedZScore = null;
  if (surgePercentage >= threshold) {
    if (zScore >= minZScore) {
      confirmedBy = "latest_window";
    } else {
      // Not significant on its own: is it the continuation of a sustained rise?
      const longWindow = resolvedWindow * SUSTAINED_WINDOWS;
      const long = calculateBaselineDemand({ orders, category, sku, windowMinutes: longWindow, referenceTime, weekendFactor });
      const longBaseline = normalLevel(long.baseline, history, SUSTAINED_WINDOWS);
      if (longBaseline > 0) {
        const longCurrent = calculateCurrentDemand({ orders, category, sku, windowMinutes: longWindow, referenceTime });
        sustainedZScore = calculateSurgeZScore(longCurrent, longBaseline, long.sampleSize);
        if (calculateSurgePercentage(longCurrent, longBaseline) >= threshold && sustainedZScore >= minZScore) {
          confirmedBy = "sustained";
        }
      }
    }
  }
  const surgeDetected = confirmedBy !== null;

  return {
    areaId: area._id,
    category,
    sku: sku ?? null,
    baselineDemand: baseline,
    currentDemand,
    surgePercentage,
    zScore,
    sustainedZScore,
    confirmedBy,
    weekendFactor,
    minZScore,
    thresholdUsed: threshold,
    windowMinutes: resolvedWindow,
    severity: surgeDetected ? deriveSeverity(surgePercentage, threshold) : null,
    surgeDetected,
    detectorStrategy: STRATEGY_NAME,
  };
}

module.exports = {
  detectSurge,
  normalLevel,
  deriveSeverity,
  DEFAULT_MIN_Z_SCORE,
  SUSTAINED_WINDOWS,
  QUIET_HOUR_BASELINE,
  STRATEGY_NAME,
};