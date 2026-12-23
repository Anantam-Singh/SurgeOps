/**
 * features.js
 * Turns a (time, area, category, ...) sample into the fixed-order numeric
 * feature vector the demand forecast model trains/predicts on. Pure — no DB
 * access — so the exact same code path is used at training time and at
 * live-prediction time (no train/serve skew).
 */

const { isWeekend } = require("../velocity");

// How many previous days feed the "usual demand at this hour" feature. Matches
// the surge detector's 5-day same-hour baseline (engine/velocity.js).
const SAME_HOUR_HISTORY_DAYS = 5;
// v6: days of a store's recent hours its usual daily volume is estimated from
// (one full week), and how far above its expected value an hour must be, in
// Poisson standard deviations, to count as a surge and be left out of it.
// Accuracy was flat from 5 to 14 days and from z = 2 to 3.5; the gentler z
// suits real orders, whose multi-unit orders are lumpier than Poisson
// (docs/ML_Model_Decision_Log.pdf).
const LEVEL_DAYS = 7;
// v11. Days the weekday inputs compare with: two of each weekday.
const WEEKDAY_DAYS = 14;
const LEVEL_TRIM_Z = 3.5;

/**
 * A store's usual daily volume from its recent hours, robust to surges: a
 * ratio of sums (units ÷ the shares of the day those hours normally carry),
 * re-estimated twice with every hour far above its expected value (more than
 * `z` Poisson standard deviations, +1 unit) replaced by that expected value.
 * `units[i]` should already be in weekday, non-festival units. Null when the
 * hours carry no expected share at all.
 */
function robustLevel(units, shares, z) {
  let sumShares = 0;
  let sumUnits = 0;
  for (let i = 0; i < units.length; i++) {
    sumShares += shares[i];
    sumUnits += units[i];
  }
  if (!(sumShares > 0)) return null;
  let level = sumUnits / sumShares;
  for (let pass = 0; pass < 2; pass++) {
    let sum = 0;
    for (let i = 0; i < units.length; i++) {
      const expected = level * shares[i];
      sum += units[i] > expected + z * Math.sqrt(expected) + 1 ? expected : units[i];
    }
    level = sum / sumShares;
  }
  return level;
}

const FEATURE_NAMES = [
  "hourOfDay",
  "dayOfWeek",
  "isWeekend",
  "categoryIndex",
  "areaUtilizationPct",
  "weatherMultiplier",
  "festivalMultiplier",
  "recentVelocity",
  // Usual demand for this store/category/hour (weekend-adjusted, like the
  // surge detector's baseline). Without it the forest had to infer each
  // store's level from ~700 sampled rows and lost to a plain 5-day median
  // (measured with `npm run eval`).
  "sameHourMedian",
  // Usual demand × festival boost. Derived here rather than passed in, so it
  // is computed identically at training and serving time.
  "expectedDemand",
  // v4. Usual demand from the store's daily volume spread over the hourly
  // pattern shared by all stores, × weekend and festival boosts. Far less noisy
  // than sameHourMedian, which rests on five single-hour counts. v6: the daily
  // volume comes from a week of hours with surges and festivals taken out
  // (robustLevel), which cut its error vs the true normal from ~14% to ~9%.
  "profileDemand",
  // v4. Last hour's demand ÷ its own normal (+1 smoothing): above 1 while a
  // surge is under way, so the model can expect it to continue. v6: the normal
  // includes that hour's festival boost, so a festival isn't read as a surge.
  "recentVsProfile",
  // v5. The hour before last: its units, and the same ratio to normal. Two
  // elevated hours in a row say more about whether a surge will continue
  // than one (cut error ~0.6% in the benchmark, docs/ML_Model_Decision_Log.pdf).
  "priorVelocity",
  "priorVsProfile",
  // v10. The hour three back, the same ratio. With the two after it the model
  // sees how long a surge has run, which says how likely it is to end (+0.2
  // accuracy points on the practice worlds, docs/ML_Model_Decision_Log.pdf).
  "thirdHourVsProfile",
  // v11. Real shops have weekly habits beyond weekday/weekend: units an hour at this
  // time a week ago, and this weekday against the average day. Cut the error
  // ~0.5% on real baskets (eval/research/r7).
  "sameHourLastWeek",
  "weekdayVsUsual",
];

// How each feature reads inside a sentence, for the transfer explanation
// ("…driven mainly by usual demand at this hour and recent order velocity").
// The dashboard keeps its own short labels in client/src/lib/format.js.
const FEATURE_DESCRIPTIONS = {
  hourOfDay: "the hour of day",
  dayOfWeek: "the day of the week",
  isWeekend: "whether it is a weekend",
  categoryIndex: "the product category",
  areaUtilizationPct: "how full the store is",
  weatherMultiplier: "the weather",
  festivalMultiplier: "upcoming festivals",
  recentVelocity: "recent order velocity",
  sameHourMedian: "usual demand at this hour",
  expectedDemand: "usual demand adjusted for festivals",
  profileDemand: "the store's usual daily volume at this time of day",
  recentVsProfile: "how far the last hour ran above normal",
  priorVelocity: "order velocity the hour before last",
  priorVsProfile: "how far the hour before last ran above normal",
  sameHourLastWeek: "demand at this time a week ago",
  weekdayVsUsual: "how this weekday usually compares with other days",
  thirdHourVsProfile: "how far the hour three back ran above normal",
};

/** Plain-language name of a feature; unknown keys are split into words. */
function describeFeature(name) {
  return FEATURE_DESCRIPTIONS[name] || String(name).replace(/([A-Z])/g, " $1").trim().toLowerCase();
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Median demand in the same hour over previous days. `history` holds one value
 * per day (most recent first); null means "no data that far back" (a new store),
 * which is skipped rather than counted as zero demand. With no history at all,
 * falls back to the most recent hour's demand.
 */
function sameHourMedian(history, fallback = 0) {
  const known = history.filter((v) => v !== null && v !== undefined);
  return known.length ? median(known) : fallback;
}

/**
 * Share of a day's demand falling in each hour (0-23), pooled over every
 * store's history so each hour's share rests on far more orders than one
 * store has. `unitsByHour[h]` holds total (weekday-equivalent) units seen in
 * hour h; with no data every hour gets 1/24.
 */
function hourSharesFromTotals(unitsByHour) {
  const total = unitsByHour.reduce((sum, v) => sum + v, 0);
  return unitsByHour.map((v) => (total > 0 ? v / total : 1 / 24));
}

/**
 * Converts demand seen in a window starting at `fromDate` to the day type of
 * a window starting at `toDate`, given weekend ÷ weekday demand
 * (engine/velocity.js computeWeekendFactors). Same rule as the detector's
 * calculateBaselineDemand.
 */
function toDayType(value, fromDate, toDate, weekendFactor = 1) {
  const weight = (date) => (isWeekend(date) ? weekendFactor : 1);
  return (value * weight(toDate)) / weight(fromDate);
}

/**
 * @param {object} sample
 * @param {Date} sample.referenceTime - end of the window this sample describes
 * @param {object} sample.area - Area document (needs capacity.maxUnits/currentUnits)
 * @param {number} sample.categoryIndex - stable integer encoding for the category
 * @param {number} sample.weatherMultiplier - >=1 impact multiplier (1 = no impact)
 * @param {number} sample.festivalMultiplier - >=1 impact multiplier (1 = no impact)
 * @param {number} sample.recentVelocity - demand in the immediately preceding window
 * @param {number} [sample.sameHourMedian] - usual demand for this hour (defaults to recentVelocity)
 * @param {number} [sample.profileDemand] - usual demand for this hour from the store's daily
 *   volume and the shared hourly pattern, before festivals (defaults to sameHourMedian)
 * @param {number} [sample.recentProfileDemand] - the same, for the hour recentVelocity covers
 * @returns {number[]} feature vector, ordered per FEATURE_NAMES
 */
function buildFeatureVector({
  referenceTime,
  area,
  categoryIndex,
  weatherMultiplier = 1,
  festivalMultiplier = 1,
  recentVelocity = 0,
  sameHourMedian: usualDemand = recentVelocity,
  profileDemand = usualDemand,
  recentProfileDemand = profileDemand,
  priorVelocity = recentVelocity,
  priorProfileDemand = recentProfileDemand,
  thirdVelocity = priorVelocity,
  thirdProfileDemand = priorProfileDemand,
  sameHourLastWeek = profileDemand,
  weekdayVsUsual = 1,
}) {
  const hourOfDay = referenceTime.getHours();
  const dayOfWeek = referenceTime.getDay();
  const weekendFlag = dayOfWeek === 0 || dayOfWeek === 6 ? 1 : 0;

  const maxUnits = area?.capacity?.maxUnits || 0;
  const currentUnits = area?.capacity?.currentUnits || 0;
  const areaUtilizationPct = maxUnits > 0 ? Math.round((currentUnits / maxUnits) * 1000) / 10 : 0;

  return [
    hourOfDay,
    dayOfWeek,
    weekendFlag,
    categoryIndex,
    areaUtilizationPct,
    weatherMultiplier,
    festivalMultiplier,
    recentVelocity,
    usualDemand,
    usualDemand * festivalMultiplier,
    profileDemand * festivalMultiplier,
    (recentVelocity + 1) / (recentProfileDemand + 1),
    priorVelocity,
    (priorVelocity + 1) / (priorProfileDemand + 1),
    (thirdVelocity + 1) / (thirdProfileDemand + 1),
    sameHourLastWeek,
    weekdayVsUsual,
  ];
}

module.exports = {
  buildFeatureVector,
  sameHourMedian,
  toDayType,
  robustLevel,
  hourSharesFromTotals,
  describeFeature,
  FEATURE_NAMES,
  SAME_HOUR_HISTORY_DAYS,
  LEVEL_DAYS,
  WEEKDAY_DAYS,
  LEVEL_TRIM_Z,
};
