/**
 * demandForecastModel.js
 * A real, trained ML model (two gradient boosting models, averaged, see
 * demandEnsemble.js) that predicts near-future demand for an area/category
 * from historical order data. Used by
 * modules/recommendations/recommendation.service.js to make transfer quantities
 * forward-looking, and its output (predictedDemand/confidence/topFeatures) is
 * fed into the AI reasoning layer so explanations are grounded in what the
 * model actually learned, not just the raw deficit math.
 */

const path = require("path");
const { Worker } = require("worker_threads");
const { fitEnsemble, loadEnsemble, predictDemand, confidenceFor } = require("./demandEnsemble");

const areaRepository = require("../../modules/areas/area.repository");
const orderRepository = require("../../modules/orders/order.repository");
const productRepository = require("../../modules/products/product.repository");
const festivalRepository = require("../../modules/events/festival.repository");
const savedForecastRepository = require("../../modules/ml/savedForecast.repository");
const { WEATHER_CATEGORY_IMPACT } = require("../enrichers/weatherEnricher");
const {
  buildFeatureVector,
  sameHourMedian,
  toDayType,
  robustLevel,
  hourSharesFromTotals,
  FEATURE_NAMES,
  SAME_HOUR_HISTORY_DAYS,
  LEVEL_DAYS,
  WEEKDAY_DAYS,
  LEVEL_TRIM_Z,
} = require("./features");
const { computeWeekendFactors, isWeekend, WEEKEND_PROFILE_DAYS } = require("../velocity");

// v2: adds the sameHourMedian input and fixes live predictions using the start
// instead of the end of the forecast window as their reference time.
// v3: sameHourMedian is weekend-adjusted; adds expectedDemand.
// v4: adds profileDemand and recentVsProfile; trains on the weather of the
// hour before the label (what a live forecast can see), not the label hour's.
// v5: replaces the random forest with a gradient boosting + Poisson GLM
// ensemble trained on 14 recency-weighted days with no 700-row cap, and a
// calibrated confidence (docs/ML_Model_Decision_Log.pdf).
// v6: a surge-robust profile. The store's usual level comes from 7 days of
// hours with surge hours counted at their expected value, the hourly pattern
// ignores festivals, festival boosts are judged at the window's
// midpoint (the hour before a festival no longer counts as festival), and
// recentVsProfile / priorVsProfile measure demand against the festival-boosted
// normal, so a festival no longer reads as a surge.
// v7: weekend factors measured like the level (festivals out, surge hours at
// their expected value, complete days only), stored with the trained model and
// used by live forecasts.
// v8: both boosters learn demand as a multiple of the hour's normal level
// (demandEnsemble.js), so stores of every size share what they learn.
// v9: the calm-hour blend is chosen on each run's last 48 hours (demandEnsemble.js).
// v10: surge hours are taken out of the shared hourly pattern (computeHourShares),
// and the hour three back vs its normal is a new input (features.js).
// v11: chosen on real supermarket baskets (eval/research/r7). The two boosters
// averaged at all hours, without the GLM and the per-run blend, plus two weekday
// inputs (features.js).
// v12: averaged with the same pair taught on other shops (eval/research/r9).
const MODEL_VERSION = "gbm_pair_v12";
// A rush: this many separate shoppers in the last hour and this many times its
// normal. Half of what it sold above normal is then expected again. The trees
// can't say so: they learn multiples, and in a quiet hour normal is near zero.
// In quick-delivery stores 60% or more of such jumps carried over; the shopper
// count keeps one big basket from looking like one (eval/research/r9/jumps.py,
// floor.py, shoppers.py).
const RUSH_SHOPPERS = 10;
const RUSH_TIMES = 4;
const RUSH_STAYS = 0.5;
const WINDOW_MINUTES = 60;
// Learning curves: error kept falling up to ~14 days of history and was flat
// beyond. Recent days still count more (RECENCY_HALF_LIFE_DAYS).
const TRAIN_LOOKBACK_DAYS = 14;
// A training row's weight halves for every this many days of age, so two weeks
// of data teach the model without drowning out this week's behaviour.
const RECENCY_HALF_LIFE_DAYS = 5;
const MIN_TRAINING_ROWS = 20;
// Days of every store's history the shared hourly pattern is estimated from.
const HOUR_SHARE_DAYS = TRAIN_LOOKBACK_DAYS + SAME_HOUR_HISTORY_DAYS;
// Median of a chi-square variable with 1 degree of freedom: where
// (count - expected)^2 / expected sits for Poisson counts (shareLumpiness).
const CHI2_1_MEDIAN = 0.455;
// Units added to both sides of weekdayVsUsual, so a few sales can't make a big ratio.
const WEEKDAY_SMOOTHING = 5;
// Hourly buckets a feature vector reads before its own window: the longer of
// the same-hour, level and weekday histories (the last looks 2 hours either side).
const HISTORY_BUCKETS =
  Math.max(SAME_HOUR_HISTORY_DAYS, LEVEL_DAYS, WEEKDAY_DAYS) * Math.round((24 * 60) / WINDOW_MINUTES) + 2;
// Order history a live forecast needs: every bucket it reads, plus a spare day,
// so that quiet hours at the start aren't taken for a store that hadn't opened yet.
const LIVE_HISTORY_MS = HISTORY_BUCKETS * WINDOW_MINUTES * 60 * 1000 + 24 * 60 * 60 * 1000;
// Safety cap only: the boosting fit is ~0.5 ms per row (in a worker thread), and
// every extra row measurably helped, unlike the old forest's 700-row cap.
const MAX_TRAINING_ROWS = 20000;
// A server that starts with a saved forecast younger than this doesn't train again.
const SAVED_FORECAST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const state = {
  model: null,
  trained: false,
  sampleCount: 0,
  lastTrainedAt: null,
  topFeatures: [],
  categoryIndex: {},
  hourShares: null, // computeHourShares() of the last training run
  weekendFactorsByArea: null, // modelWeekendProfile() factors of the last training run
  profile: null, // both of the above, set before the fit
};

function getCategoryIndex(category) {
  if (!(category in state.categoryIndex)) {
    state.categoryIndex[category] = Object.keys(state.categoryIndex).length;
  }
  return state.categoryIndex[category];
}

async function resolveCategories() {
  const { items } = await productRepository.findAll({}, { page: 1, limit: 100 });
  const categories = [...new Set(items.map((p) => p.category))];
  return categories.length ? categories : ["beverages", "snacks", "essentials"];
}

function festivalMultiplierAt(festivals, category, referenceTime) {
  let best = 1;
  for (const festival of festivals) {
    if (referenceTime < festival.startDate || referenceTime > festival.endDate) continue;
    for (const impact of festival.categoryImpacts) {
      if (impact.category === category && impact.multiplier > best) best = impact.multiplier;
    }
  }
  return best;
}

/** Festival boost for the window ending at `end`, judged at its midpoint. */
function festivalForWindow(festivals, category, end) {
  return festivalMultiplierAt(festivals, category, new Date(end.getTime() - (WINDOW_MINUTES * 60 * 1000) / 2));
}

/**
 * Forecasts for feature vectors from a trained ensemble (loadEnsemble): the
 * blended forecast, rounded and never negative, and its confidence, the
 * chance the actual lands within ±20% / ±2 units. Used by live predictions and
 * the offline evaluation alike. `shoppers[i]`: orders with this category in the
 * hour before row i.
 */
function forecastWithModel(model, featureRows, shoppers = []) {
  return predictDemand(model, featureRows)
    .map((mean, i) => Math.max(mean, rushFloor(featureRows[i], shoppers[i])))
    .map((mean) => ({
      predictedDemand: Math.max(0, Math.round(mean)),
      confidence: confidenceFor(mean, model.dispersion),
    }));
}

/** The least to expect right after a rush (RUSH_* above); 0 if there wasn't one. */
function rushFloor(features, shoppers = 0) {
  if (shoppers < RUSH_SHOPPERS) return 0;
  const of = (name) => features[FEATURE_NAMES.indexOf(name)];
  const sold = of("recentVelocity");
  const usual = (sold + 1) / of("recentVsProfile") - 1; // what was normal for that hour
  if (sold < RUSH_TIMES * usual) return 0;
  return of("profileDemand") + RUSH_STAYS * (sold - usual);
}

/**
 * Per-row training weights: 1 for the newest window, halving every
 * RECENCY_HALF_LIFE_DAYS of age before `now`.
 */
function recencyWeights(rows, now) {
  const halfLifeMs = RECENCY_HALF_LIFE_DAYS * 24 * 60 * 60 * 1000;
  return rows.map((r) => 0.5 ** (Math.max(0, now - r.windowEnd.getTime()) / halfLifeMs));
}

/**
 * Fits the ensemble on training rows on the calling thread, weighting rows by
 * age before `now`. The offline evaluation uses this; production runs the same
 * fit in a worker (trainFromDatabase).
 */
function fitRows(rows, now) {
  const { modelJSON, featureImportances } = fitEnsemble(
    rows.map((r) => r.features),
    rows.map((r) => r.label),
    { weights: recencyWeights(rows, now) }
  );
  return { model: loadEnsemble(modelJSON), featureImportances };
}

// Train in a worker thread so the CPU-bound fit never blocks the main event
// loop / incoming requests. Resolves with the serialized model and its feature
// importances; rejects on worker error so the caller keeps the previous model
// rather than a half-built one.
function trainInWorker(X, y, weights) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, "trainingWorker.js"));
    let settled = false;
    const done = (fn, arg) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      fn(arg);
    };
    worker.once("message", (msg) => {
      if (msg.ok) done(resolve, msg);
      else done(reject, new Error(msg.error));
    });
    worker.once("error", (err) => done(reject, err));
    worker.once("exit", (code) => {
      if (code !== 0) done(reject, new Error(`Training worker exited with code ${code}`));
    });
    worker.postMessage({ X, y, weights });
  });
}

// Reservoir-ish random sample (order doesn't matter for training data) — keeps
// training bounded without biasing toward whichever areas/buckets happened to
// be built first.
function sampleRows(rows, maxRows) {
  if (rows.length <= maxRows) return rows;
  const shuffled = [...rows];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, maxRows);
}

function rankFeatureImportance(importances) {
  return FEATURE_NAMES.map((name, i) => ({
    name,
    importance: Math.round((importances[i] ?? 0) * 1000) / 1000,
  })).sort((a, b) => b.importance - a.importance);
}

function groupOrdersByArea(areas, orders) {
  const byArea = new Map();
  for (const order of orders) {
    const key = order.areaId.toString();
    const list = byArea.get(key);
    if (list) list.push(order);
    else byArea.set(key, [order]);
  }
  return areas.map((area) => [area, byArea.get(area._id.toString()) || []]);
}

/**
 * Pre-aggregates one store's orders into hourly buckets counted back from
 * `now`: bucket 1 is [now - 1h, now), bucket 2 the hour before, and so on.
 * Single pass: the naive version re-filtered every order per bucket per
 * category, which blocked the event loop for seconds on realistic data.
 */
function bucketOrders(orders, now, maxBucket) {
  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const qty = new Map(); // bucket -> Map(category -> units)
  const orderCount = new Map(); // bucket -> orders
  const shoppers = new Map(); // bucket -> Map(category -> orders with that category)
  const weather = new Map(); // bucket -> { condition: orders }
  let firstOrderAt = Infinity; // history before this is unknown, not zero demand
  for (const order of orders) {
    const placedAt = new Date(order.placedAt).getTime();
    const age = now - placedAt;
    if (age < 0) continue;
    if (placedAt < firstOrderAt) firstOrderAt = placedAt;
    const b = Math.floor(age / windowMs) + 1;
    if (b > maxBucket) continue;

    orderCount.set(b, (orderCount.get(b) || 0) + 1);
    let byCategory = qty.get(b);
    if (!byCategory) qty.set(b, (byCategory = new Map()));
    for (const item of order.items) {
      byCategory.set(item.category, (byCategory.get(item.category) || 0) + item.qty);
    }
    if (!shoppers.has(b)) shoppers.set(b, new Map());
    const counts = shoppers.get(b);
    for (const category of new Set(order.items.map((item) => item.category))) counts.set(category, (counts.get(category) || 0) + 1);
    const condition = order.metadata?.weatherAtOrder?.condition;
    if (condition) {
      let counts = weather.get(b);
      if (!counts) weather.set(b, (counts = {}));
      counts[condition] = (counts[condition] || 0) + 1;
    }
  }
  return { qty, orderCount, shoppers, weather, firstOrderAt };
}

function weatherMultiplierForBucket(buckets, b, category) {
  const counts = buckets.weather.get(b);
  if (!counts) return 1;
  const topCondition = Object.keys(counts).sort((a, c) => counts[c] - counts[a])[0];
  const impact = WEATHER_CATEGORY_IMPACT[topCondition];
  return impact && impact.category === category ? impact.multiplier : 1;
}

/**
 * Each category's share of daily demand per hour of day (0-23), pooled over
 * every store's last `days` days, in weekday-equivalent, non-festival units so
 * weekends and festivals don't distort it. Stored with the trained model: live
 * forecasts reuse it.
 *
 * v10: surge hours are counted at their expected value, as in the store's level
 * (robustLevel). Surges happen in trading hours, so left in they inflated the
 * daytime shares and deflated the night ones by 3-6%. The test for "far above
 * expected" allows for how lumpy each category's orders are (shareLumpiness):
 * a plain Poisson test (round 2) also cut ordinary hours of multi-unit orders
 * and cost accuracy on real orders. Two passes, like robustLevel.
 */
function computeHourShares({
  areas,
  orders,
  categories,
  now = Date.now(),
  days = HOUR_SHARE_DAYS,
  weekendFactorsByArea = {},
  festivalsByCity = {},
}) {
  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const maxBucket = Math.floor((days * 24 * 60) / WINDOW_MINUTES);
  // Each store/category's hours in weekday, non-festival units, empty hours included.
  const series = [];
  for (const [area, areaOrders] of groupOrdersByArea(areas, orders)) {
    const factors = weekendFactorsByArea[area._id.toString()] || {};
    const festivals = festivalsByCity[area.city] || [];
    const buckets = bucketOrders(areaOrders, now, maxBucket);
    for (const category of categories) {
      const hours = [];
      const units = [];
      for (let b = 1; b <= maxBucket; b++) {
        const end = new Date(now - (b - 1) * windowMs);
        if (end.getTime() <= buckets.firstOrderAt) break;
        const start = new Date(end.getTime() - windowMs);
        const weekend = isWeekend(start) ? factors[category] ?? 1 : 1;
        hours.push(start.getHours());
        units.push((buckets.qty.get(b)?.get(category) ?? 0) / weekend / festivalForWindow(festivals, category, end));
      }
      if (units.length) series.push({ category, hours, units });
    }
  }
  const sharesOf = (clean) => {
    const totals = Object.fromEntries(categories.map((c) => [c, new Array(24).fill(0)]));
    for (const { category, hours, units } of series) {
      const keep = clean ? clean(category, hours, units) : units;
      for (let i = 0; i < keep.length; i++) totals[category][hours[i]] += keep[i];
    }
    return Object.fromEntries(categories.map((c) => [c, hourSharesFromTotals(totals[c])]));
  };
  let shares = sharesOf(null);
  for (let pass = 0; pass < 2; pass++) {
    const prev = shares;
    const expectedOf = ({ category, hours, units }) => {
      const level = robustLevel(units, hours.map((h) => prev[category][h]), LEVEL_TRIM_Z);
      return hours.map((h) => (level ?? 0) * prev[category][h]);
    };
    const lumpiness = shareLumpiness(series, categories, expectedOf);
    shares = sharesOf((category, hours, units) => {
      const e = expectedOf({ category, hours, units });
      const spread = lumpiness[category];
      return units.map((u, i) => (u > e[i] + LEVEL_TRIM_Z * Math.sqrt(spread * e[i]) + 1 ? e[i] : u));
    });
  }
  return shares;
}

/**
 * How lumpy each category's hours are next to Poisson counts: the median of
 * (units - expected)^2 / expected over hours expecting 1+ unit, ÷ 0.455 (that
 * median for Poisson counts). 1 for Poisson; ~1.2-1.5 when orders carry
 * several units each. Never below 1, so smooth data keep the Poisson test.
 */
function shareLumpiness(series, categories, expectedOf) {
  const out = {};
  for (const category of categories) {
    const z2 = [];
    for (const s of series) {
      if (s.category !== category) continue;
      const e = expectedOf(s);
      for (let i = 0; i < s.units.length; i++) if (e[i] >= 1) z2.push((s.units[i] - e[i]) ** 2 / e[i]);
    }
    z2.sort((a, b) => a - b);
    out[category] = z2.length ? Math.max(1, z2[Math.floor(z2.length / 2)] / CHI2_1_MEDIAN) : 1;
  }
  return out;
}

/**
 * One store's weekend ÷ weekday demand per category, measured like the normal
 * level: each hour of the last `days` complete days in non-festival units
 * against the pooled hourly pattern, surge hours counted at their expected
 * value (robustLevel), then weekend level ÷ weekday level. Plain day totals
 * (velocity.js computeWeekendFactors, which the surge detector keeps) let a
 * festival or a few surge hours on a handful of days pull the ratio around:
 * on the benchmark worlds this halves the error, about 15% to 8%. Complete
 * days only, like computeWeekendFactors: hours of today with no orders yet
 * (or a feed that stopped) would otherwise count as zero weekday demand.
 * Categories without a day of weekend hours and two days of weekday hours
 * keep `fallback`.
 */
function computeRobustWeekendFactors({
  orders,
  categories,
  festivals = [],
  hourShares,
  now = Date.now(),
  days = WEEKEND_PROFILE_DAYS,
  fallback = {},
}) {
  const hourMs = 60 * 60 * 1000;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const from = new Date(today);
  from.setDate(from.getDate() - days);
  const hourOf = (t) => {
    const d = new Date(t);
    d.setMinutes(0, 0, 0);
    return d.getTime();
  };
  const units = new Map(); // `${category}|${hour start}` -> units
  let firstOrderAt = Infinity;
  for (const order of orders) {
    const t = new Date(order.placedAt).getTime();
    if (t >= today.getTime()) continue;
    if (t < firstOrderAt) firstOrderAt = t;
    if (t < from.getTime()) continue;
    for (const item of order.items) {
      const key = `${item.category}|${hourOf(t)}`;
      units.set(key, (units.get(key) || 0) + item.qty);
    }
  }
  const factors = { ...fallback };
  if (firstOrderAt === Infinity) return factors;
  // Hours before the store's first order are unknown history, not zero demand.
  const firstHour = Math.max(from.getTime(), hourOf(firstOrderAt));
  for (const category of categories) {
    const shares = hourShares?.[category];
    if (!shares) continue;
    const weekend = { units: [], expected: [] };
    const weekday = { units: [], expected: [] };
    for (let t = firstHour; t < today.getTime(); t += hourMs) {
      const start = new Date(t);
      const group = isWeekend(start) ? weekend : weekday;
      group.units.push((units.get(`${category}|${t}`) || 0) / festivalForWindow(festivals, category, new Date(t + hourMs)));
      group.expected.push(shares[start.getHours()]);
    }
    if (weekend.units.length < 24 || weekday.units.length < 48) continue;
    const weekendLevel = robustLevel(weekend.units, weekend.expected, LEVEL_TRIM_Z);
    const weekdayLevel = robustLevel(weekday.units, weekday.expected, LEVEL_TRIM_Z);
    if (!(weekendLevel > 0) || !(weekdayLevel > 0)) continue;
    factors[category] = Math.round(Math.min(2, Math.max(0.5, weekendLevel / weekdayLevel)) * 1000) / 1000;
  }
  return factors;
}

/**
 * The weekend factors and hourly pattern the forecaster trains and serves
 * with. Starts from each store's plain factors (`weekendFactorsByArea`, the
 * detector's), measures the pattern with them, re-measures each store's
 * factors against that pattern (computeRobustWeekendFactors), then the pattern
 * again with the cleaner factors. `cutoffFor(areaId)` is the time each store's
 * history ends (default `now`; the hold-out evaluation splits per store);
 * stores it returns undefined for are skipped.
 */
function modelWeekendProfile({
  areas,
  orders,
  categories,
  festivalsByCity = {},
  now = Date.now(),
  cutoffFor = () => now,
  weekendFactorsByArea = {},
  shareOrders = orders,
  shareDays = HOUR_SHARE_DAYS,
}) {
  const shareArgs = { areas, orders: shareOrders, categories, now, days: shareDays, festivalsByCity };
  const plainShares = computeHourShares({ ...shareArgs, weekendFactorsByArea });
  const cleaned = {};
  for (const [area, areaOrders] of groupOrdersByArea(areas, orders)) {
    const id = area._id.toString();
    const cutoff = cutoffFor(id);
    if (cutoff === undefined) continue;
    cleaned[id] = computeRobustWeekendFactors({
      orders: areaOrders.filter((o) => new Date(o.placedAt).getTime() < cutoff),
      categories,
      festivals: festivalsByCity[area.city] || [],
      hourShares: plainShares,
      now: cutoff,
      fallback: weekendFactorsByArea[id] || {},
    });
  }
  return { weekendFactorsByArea: cleaned, hourShares: computeHourShares({ ...shareArgs, weekendFactorsByArea: cleaned }) };
}

/**
 * Feature vector for the window bucket `b` covers ([now - b·h, now - (b-1)·h)),
 * from the buckets before it only. b = 0 is the coming hour (a live forecast);
 * b >= 1 is a training row. The one place features are computed, so training
 * and serving cannot drift apart.
 */
function featuresForBucket({ b, buckets, now, area, category, festivals, weekendFactor = 1, hourShares }) {
  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const bucketsPerDay = Math.round((24 * 60) / WINDOW_MINUTES);
  const end = new Date(now - (b - 1) * windowMs);
  const startOf = (k) => new Date(now - k * windowMs);
  const unitsIn = (k) => buckets.qty.get(k)?.get(category) ?? 0;
  // A bucket that ended before the store's first order is unknown history.
  const known = (k) => now - (k - 1) * windowMs > buckets.firstOrderAt;
  const weight = (date) => (isWeekend(date) ? weekendFactor : 1);

  const recentVelocity = unitsIn(b + 1);
  const priorVelocity = unitsIn(b + 2);

  // Same window on each of the previous days, in this window's day type.
  const history = [];
  for (let d = 1; d <= SAME_HOUR_HISTORY_DAYS; d++) {
    const k = b + d * bucketsPerDay;
    history.push(known(k) ? toDayType(unitsIn(k), startOf(k), startOf(b), weekendFactor) : null);
  }
  const usualDemand = sameHourMedian(history, recentVelocity);

  const festivalAt = (k) => festivalForWindow(festivals, category, new Date(now - (k - 1) * windowMs));
  const shares = hourShares?.[category];
  // The store's usual daily volume from its last LEVEL_DAYS of hours, in
  // weekday, non-festival units, with surge hours counted at their expected value.
  let level = null;
  if (shares) {
    const units = [];
    const expected = [];
    for (let k = b + 1; k <= b + LEVEL_DAYS * bucketsPerDay && known(k); k++) {
      units.push(unitsIn(k) / weight(startOf(k)) / festivalAt(k));
      expected.push(shares[startOf(k).getHours()]);
    }
    if (units.length) level = robustLevel(units, expected, LEVEL_TRIM_Z);
  }
  const profileAt = (k) =>
    level !== null && shares ? level * shares[startOf(k).getHours()] * weight(startOf(k)) : null;
  const profileDemand = profileAt(b) ?? usualDemand;
  // Profiles of the last two hours for recentVsProfile / priorVsProfile,
  // including any festival boost then, so a festival doesn't read as a surge.
  const ratioProfileAt = (k) => {
    const p = profileAt(k);
    return p === null ? null : p * festivalAt(k);
  };

  // v11. This weekday at this time of day: units an hour a week ago, and the
  // same weekday over two weeks against all days. Several hours together,
  // because a single hour a week ago is mostly noise.
  const around = (day, hoursEachSide) => {
    let sum = 0;
    for (let i = -hoursEachSide; i <= hoursEachSide; i++) {
      const k = b + day * bucketsPerDay + i;
      if (!known(k)) return null;
      sum += unitsIn(k) / festivalAt(k);
    }
    return sum;
  };
  const lastWeek = around(7, 1);
  const days = [];
  for (let d = 1; d <= WEEKDAY_DAYS; d++) days.push(around(d, 2));
  const mean = (v) => v.reduce((sum, x) => sum + x, 0) / v.length;
  const sameWeekday = days.filter((v, i) => v !== null && (i + 1) % 7 === 0);
  const anyDay = days.filter((v) => v !== null);

  return buildFeatureVector({
    sameHourLastWeek: lastWeek === null ? profileDemand : lastWeek / 3,
    weekdayVsUsual: sameWeekday.length ? (mean(sameWeekday) + WEEKDAY_SMOOTHING) / (mean(anyDay) + WEEKDAY_SMOOTHING) : 1,
    referenceTime: end,
    area,
    categoryIndex: getCategoryIndex(category),
    // Weather of the hour just finished: the most recent a forecast can know.
    weatherMultiplier: weatherMultiplierForBucket(buckets, b + 1, category),
    festivalMultiplier: festivalForWindow(festivals, category, end),
    recentVelocity,
    sameHourMedian: usualDemand,
    profileDemand,
    recentProfileDemand: ratioProfileAt(b + 1) ?? profileDemand,
    priorVelocity,
    priorProfileDemand: ratioProfileAt(b + 2) ?? profileDemand,
    thirdVelocity: unitsIn(b + 3),
    thirdProfileDemand: ratioProfileAt(b + 3) ?? profileDemand,
  });
}

/**
 * Buckets historical orders into hourly (WINDOW_MINUTES) windows per
 * area x category and builds {features, label} training rows.
 *
 * Single pass over orders: the naive version re-filtered every area's full
 * order list once per bucket per category (O(areas × categories × buckets ×
 * orders) synchronous work), which measured 5-10s+ of event-loop blockage on
 * realistic data — during which the entire server was unresponsive. This
 * pre-aggregation is O(orders + areas × categories × buckets) and finishes in
 * milliseconds at the same scale.
 */
async function buildTrainingRows({
  areas,
  orders,
  categories,
  festivalsByCity,
  // Overridable so the offline evaluation (eval/) can backtest on historical
  // windows with the exact same row-building code production trains on.
  now = Date.now(),
  lookbackDays = TRAIN_LOOKBACK_DAYS,
  // areaId -> { category -> weekend ÷ weekday demand } (computeWeekendFactors).
  weekendFactorsByArea = {},
  // Share of each hour in a day, pooled over all stores. Pass the training
  // run's own when building rows for a later period (the evaluation does), so
  // the hourly pattern never comes from the hours being forecast.
  hourShares = null,
}) {
  const rows = [];
  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const totalBuckets = Math.floor((lookbackDays * 24 * 60) / WINDOW_MINUTES);
  const shares =
    hourShares ?? computeHourShares({ areas, orders, categories, now, weekendFactorsByArea, festivalsByCity });

  for (const [area, areaOrders] of groupOrdersByArea(areas, orders)) {
    const festivals = festivalsByCity[area.city] || [];
    const weekendFactors = weekendFactorsByArea[area._id.toString()] || {};
    // Buckets N+1 and N+2 feed bucket N's recent/prior velocity; older buckets
    // are only read, never labelled (same-hour history, daily level).
    const buckets = bucketOrders(areaOrders, now, totalBuckets + HISTORY_BUCKETS);

    for (const category of categories) {
      const weekendFactor = weekendFactors[category] ?? 1;

      for (let b = totalBuckets; b >= 1; b--) {
        // Skip fully empty buckets so the model isn't trained on wall-to-wall zeros
        // from before the area had any order history.
        if (!buckets.orderCount.get(b) && !buckets.orderCount.get(b + 1)) continue;

        const features = featuresForBucket({
          b, buckets, now, area, category, festivals, weekendFactor, hourShares: shares,
        });
        const label = buckets.qty.get(b)?.get(category) ?? 0;

        // areaId/category/windowEnd are bookkeeping for evaluation (time-based
        // splits, baselines); training only ever reads features + label.
        const windowEnd = new Date(now - (b - 1) * windowMs);
        const shoppers = buckets.shoppers.get(b + 1)?.get(category) ?? 0;
        rows.push({ features, label, areaId: area._id.toString(), category, windowEnd, shoppers });
      }
    }
  }

  return rows;
}

async function trainFromDatabase() {
  const areas = await areaRepository.findAll({});
  const categories = await resolveCategories();

  // Labelled days plus the same-hour history they look back on (and one window
  // for the oldest row's recentVelocity), or the weekend-profile history if longer.
  const historyDays = Math.max(
    TRAIN_LOOKBACK_DAYS + Math.max(SAME_HOUR_HISTORY_DAYS, LEVEL_DAYS, WEEKDAY_DAYS),
    HOUR_SHARE_DAYS,
    WEEKEND_PROFILE_DAYS + 1
  );
  const from = new Date(Date.now() - historyDays * 24 * 60 * 60 * 1000 - WINDOW_MINUTES * 60 * 1000);
  const ordersByArea = await Promise.all(areas.map((area) => orderRepository.findForTraining(area._id.toString(), from)));
  const orders = ordersByArea.flat();

  const cities = [...new Set(areas.map((a) => a.city))];
  const festivalLists = await Promise.all(cities.map((city) => festivalRepository.findAll({ city })));
  const festivalsByCity = Object.fromEntries(cities.map((city, i) => [city, festivalLists[i]]));

  const now = Date.now();
  const profile = modelWeekendProfile({
    areas, orders, categories, festivalsByCity, now,
    weekendFactorsByArea: Object.fromEntries(areas.map((area, i) => [area._id.toString(), computeWeekendFactors(ordersByArea[i], { referenceTime: new Date(now) })])),
  });
  const { weekendFactorsByArea, hourShares } = profile;
  // Known from here on, also while the forecaster is still being fitted: the
  // surge model (networkReader.js) needs nothing else.
  if (orders.length) state.profile = { weekendFactorsByArea, hourShares };
  const allRows = await buildTrainingRows({ areas, orders, categories, festivalsByCity, now, weekendFactorsByArea, hourShares });

  if (allRows.length < MIN_TRAINING_ROWS) {
    state.trained = false;
    state.sampleCount = allRows.length;
    return getStatus();
  }

  const rows = sampleRows(allRows, MAX_TRAINING_ROWS);
  const X = rows.map((r) => r.features);
  const y = rows.map((r) => r.label);

  // Fit off the main thread; load the serialized result back here for serving.
  const { modelJSON, featureImportances } = await trainInWorker(X, y, recencyWeights(rows, now));

  state.model = loadEnsemble(modelJSON);
  state.hourShares = hourShares;
  state.weekendFactorsByArea = weekendFactorsByArea;
  state.trained = true;
  state.sampleCount = rows.length;
  state.lastTrainedAt = new Date();
  state.topFeatures = rankFeatureImportance(featureImportances);

  await saveForecast(modelJSON).catch((err) => console.warn("The trained forecast couldn't be saved:", err.message));
  return getStatus();
}

async function saveForecast(modelJSON) {
  const { hourShares, weekendFactorsByArea, categoryIndex, sampleCount, topFeatures } = state;
  await savedForecastRepository.save({
    modelVersion: MODEL_VERSION,
    trainedAt: state.lastTrainedAt,
    json: JSON.stringify({ modelJSON, hourShares, weekendFactorsByArea, categoryIndex, sampleCount, topFeatures }),
  });
}

/** Uses the last trained forecast, if this version made one. Returns its age in milliseconds, or null. */
async function restoreForecast() {
  const saved = await savedForecastRepository.find(MODEL_VERSION);
  if (!saved) return null;
  const { modelJSON, hourShares, weekendFactorsByArea, categoryIndex, sampleCount, topFeatures } = JSON.parse(saved.json);
  Object.assign(state, {
    model: loadEnsemble(modelJSON),
    trained: true,
    lastTrainedAt: saved.trainedAt,
    hourShares,
    weekendFactorsByArea,
    categoryIndex,
    sampleCount,
    topFeatures,
    profile: { weekendFactorsByArea, hourShares },
  });
  return Date.now() - saved.trainedAt.getTime();
}

/** At startup: the saved forecast works from the first second; training follows only if it is missing or old. */
async function restoreOrTrain() {
  const age = await restoreForecast().catch((err) => {
    console.warn("The saved forecast couldn't be read:", err.message);
    return null;
  });
  return age !== null && age < SAVED_FORECAST_MAX_AGE_MS ? getStatus() : trainFromDatabase();
}

/**
 * Feature vector for forecasting the window after `referenceTime`. Pure, so a
 * test can check it matches the training row for the same window exactly.
 */
function buildLiveFeatures({
  area,
  category,
  orders,
  festivals,
  referenceTime,
  weekendFactor = 1,
  hourShares = state.hourShares,
}) {
  // Forecasts the NEXT window, [referenceTime, referenceTime + window): bucket
  // 0 counted back from referenceTime. A training row labels bucket b >= 1 the
  // same way, so both go through featuresForBucket and line up exactly.
  const now = referenceTime.getTime();
  const pastOrders = orders.filter((o) => new Date(o.placedAt).getTime() < now);
  const buckets = bucketOrders(pastOrders, now, HISTORY_BUCKETS + 2);
  return featuresForBucket({ b: 0, buckets, now, area, category, festivals, weekendFactor, hourShares });
}

/**
 * Live prediction for one area/category, built from the same orders the
 * caller already has on hand (avoids a duplicate DB round-trip).
 */
async function predictForAreaCategory({ area, category, orders, referenceTime = new Date(), weekendFactor = 1 }) {
  if (!state.trained || !state.model) {
    return { predictedDemand: null, confidence: null, topFeatures: [], modelVersion: MODEL_VERSION, trained: false };
  }

  const festivals = await festivalRepository.findAll({ city: area.city });
  // The factor this store was trained with (refreshed every retrain); the
  // caller's plain factor only for a store the last training run didn't see.
  const storedFactor = state.weekendFactorsByArea?.[area._id.toString()]?.[category];
  const features = buildLiveFeatures({ area, category, orders, festivals, referenceTime, weekendFactor: storedFactor ?? weekendFactor });

  const hourAgo = referenceTime.getTime() - WINDOW_MINUTES * 60 * 1000;
  const shoppers = orders.filter((o) => {
    const placedAt = new Date(o.placedAt).getTime();
    return placedAt >= hourAgo && placedAt < referenceTime.getTime() && o.items.some((item) => item.category === category);
  }).length;
  const [{ predictedDemand, confidence }] = forecastWithModel(state.model, [features], [shoppers]);

  return {
    predictedDemand,
    confidence,
    topFeatures: state.topFeatures.slice(0, 3),
    modelVersion: MODEL_VERSION,
    trained: true,
  };
}

/** The daily pattern and weekend factors of the last run, or null before the first one. */
const getProfile = () => state.profile;

function getStatus() {
  return {
    trained: state.trained,
    sampleCount: state.sampleCount,
    lastTrainedAt: state.lastTrainedAt,
    topFeatures: state.topFeatures.slice(0, 5),
    modelVersion: MODEL_VERSION,
  };
}

module.exports = {
  computeHourShares,
  computeRobustWeekendFactors,
  modelWeekendProfile,
  trainFromDatabase,
  restoreForecast,
  restoreOrTrain,
  getProfile,
  festivalMultiplierAt,
  predictForAreaCategory,
  getStatus,
  // Exposed for the offline evaluation harness (eval/), so it measures the
  // production pipeline itself rather than a re-implementation of it.
  buildTrainingRows,
  buildLiveFeatures,
  sampleRows,
  recencyWeights,
  fitRows,
  forecastWithModel,
  rankFeatureImportance,
  MAX_TRAINING_ROWS,
  TRAIN_LOOKBACK_DAYS,
  LIVE_HISTORY_MS,
  WINDOW_MINUTES,
  MODEL_VERSION,
};
