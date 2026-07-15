/**
 * features.js
 * Turns a (time, area, category, ...) sample into the fixed-order numeric
 * feature vector the demand forecast model trains/predicts on. Pure — no DB
 * access — so the exact same code path is used at training time and at
 * live-prediction time (no train/serve skew).
 */

const FEATURE_NAMES = [
  "hourOfDay",
  "dayOfWeek",
  "isWeekend",
  "categoryIndex",
  "areaUtilizationPct",
  "weatherMultiplier",
  "festivalMultiplier",
  "recentVelocity",
];

/**
 * @param {object} sample
 * @param {Date} sample.referenceTime - end of the window this sample describes
 * @param {object} sample.area - Area document (needs capacity.maxUnits/currentUnits)
 * @param {number} sample.categoryIndex - stable integer encoding for the category
 * @param {number} sample.weatherMultiplier - >=1 impact multiplier (1 = no impact)
 * @param {number} sample.festivalMultiplier - >=1 impact multiplier (1 = no impact)
 * @param {number} sample.recentVelocity - demand in the immediately preceding window
 * @returns {number[]} feature vector, ordered per FEATURE_NAMES
 */
function buildFeatureVector({
  referenceTime,
  area,
  categoryIndex,
  weatherMultiplier = 1,
  festivalMultiplier = 1,
  recentVelocity = 0,
}) {
  const hourOfDay = referenceTime.getHours();
  const dayOfWeek = referenceTime.getDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6 ? 1 : 0;

  const maxUnits = area?.capacity?.maxUnits || 0;
  const currentUnits = area?.capacity?.currentUnits || 0;
  const areaUtilizationPct = maxUnits > 0 ? Math.round((currentUnits / maxUnits) * 1000) / 10 : 0;

  return [
    hourOfDay,
    dayOfWeek,
    isWeekend,
    categoryIndex,
    areaUtilizationPct,
    weatherMultiplier,
    festivalMultiplier,
    recentVelocity,
  ];
}

module.exports = { buildFeatureVector, FEATURE_NAMES };
