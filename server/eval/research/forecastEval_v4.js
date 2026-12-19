/**
 * forecastEval_v4.js: a replica of the v4 random-forest forecaster inside the
 * current evaluation code, so compare-db.js can score v4 and v5 on the same
 * orders and split. Everything except train()/predictRows() is forecastEval.js.
 *
 * forecastEval.js
 * Backtests the production demand-forecast model (engine/ml/demandForecastModel.js)
 * on data it was not trained on, using the SAME row builder, training window,
 * recency weights and model settings as production — only the clock is moved.
 *
 * Every prediction is compared with three naive forecasts. A model that can't
 * beat "same as last hour" isn't adding value, whatever its absolute error.
 *   - last hour        : demand next hour = demand this hour
 *   - same hour yesterday
 *   - 5-day same-hour median (the surge detector's own idea of "normal")
 */

const model = require("../../src/engine/ml/demandForecastModel");
const { FEATURE_NAMES } = require("../../src/engine/ml/features");
const { computeWeekendFactors } = require("../../src/engine/velocity");
const { regressionMetrics, classificationMetrics, skillScore, spearman, median } = require("../metrics");

const HOUR = 60 * 60 * 1000;
const RECENT_VELOCITY = FEATURE_NAMES.indexOf("recentVelocity");

const keyOf = (areaId, category, t) => `${areaId}|${category}|${t}`;

function buildLookup(rows) {
  const map = new Map();
  for (const r of rows) map.set(keyOf(r.areaId, r.category, r.windowEnd.getTime()), r.label);
  // Buckets with no orders at all are skipped by the row builder: they are 0 units.
  return (areaId, category, t) => map.get(keyOf(areaId, category, t)) ?? 0;
}

/**
 * Each store's weekend factors as production would have computed them at
 * `cutoff` (trainFromDatabase): only from orders placed before it.
 */
function weekendFactorsAt(areas, orders, cutoffFor) {
  const out = {};
  for (const area of areas) {
    const id = area._id.toString();
    const cutoff = cutoffFor(id);
    if (cutoff === undefined) continue;
    const past = orders.filter((o) => o.areaId.toString() === id && new Date(o.placedAt).getTime() < cutoff);
    out[id] = computeWeekendFactors(past, { referenceTime: new Date(cutoff) });
  }
  return out;
}

// v4 replica: random forest (60 trees, depth 16, split >= 10, 80% features), 700
// sampled rows, 12 features, forecast = 60% forest + 40% profile formula,
// confidence from per-tree spread.
const { RandomForestRegression } = require("ml-random-forest") /* npm i --no-save ml-random-forest */;
const V4 = { nEstimators: 60, seed: 42, maxFeatures: 0.8, replacement: true, treeOptions: { maxDepth: 16, minNumSamples: 10 }, noOOB: true };
const F12 = (f) => f.slice(0, 12);
function v4Confidence(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const std = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  const rel = mean > 0 ? std / mean : std;
  return Math.round(Math.max(0.3, Math.min(0.95, 1 / (1 + rel))) * 100) / 100;
}
function train(rows) {
  const sampled = model.sampleRows(rows, 700);
  const t0 = Date.now();
  const forest = new RandomForestRegression(V4);
  forest.train(sampled.map((r) => F12(r.features)), sampled.map((r) => r.label));
  const featureImportances = forest.featureImportance();
  return { model: forest, featureImportances, trainRows: sampled.length, availableRows: rows.length, trainMs: Date.now() - t0 };
}
const PROFILE = 10;
function predictRows(forest, rows, lookup) {
  if (!rows.length) return [];
  const perTree = forest.predictionValues(rows.map((r) => F12(r.features)));
  const forecasts = rows.map((r, i) => {
    const values = Array.from(perTree.getRow(i), (v) => 0.6 * v + 0.4 * r.features[PROFILE]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return { predictedDemand: Math.max(0, Math.round(mean)), confidence: v4Confidence(values) };
  });
  return rows.map((r, i) => {
    const t = r.windowEnd.getTime();
    const history = [1, 2, 3, 4, 5].map((d) => lookup(r.areaId, r.category, t - d * 24 * HOUR));
    return { areaId: r.areaId, category: r.category, windowEnd: r.windowEnd, actual: r.label, predicted: forecasts[i].predictedDemand,
      confidence: forecasts[i].confidence, lastHour: r.features[RECENT_VELOCITY], sameHourYesterday: history[0], median5d: median(history) };
  });
}

function scoreRecords(records) {
  const actual = records.map((r) => r.actual);
  const m = regressionMetrics(actual, records.map((r) => r.predicted));
  const baselines = {
    lastHour: regressionMetrics(actual, records.map((r) => r.lastHour)),
    sameHourYesterday: regressionMetrics(actual, records.map((r) => r.sameHourYesterday)),
    median5d: regressionMetrics(actual, records.map((r) => r.median5d)),
  };
  const bestBaseline = Object.entries(baselines).reduce((a, b) => (b[1].mae < a[1].mae ? b : a));
  return {
    model: m,
    baselines,
    skill: {
      vsLastHour: skillScore(m.mae, baselines.lastHour.mae),
      vsSameHourYesterday: skillScore(m.mae, baselines.sameHourYesterday.mae),
      vsMedian5d: skillScore(m.mae, baselines.median5d.mae),
    },
    bestBaseline: { name: bestBaseline[0], mae: bestBaseline[1].mae },
  };
}

function breakdowns(records) {
  const byCategory = {};
  for (const c of [...new Set(records.map((r) => r.category))]) {
    const s = records.filter((r) => r.category === c);
    byCategory[c] = regressionMetrics(s.map((r) => r.actual), s.map((r) => r.predicted));
  }

  // Does the model's confidence mean anything? Lower-confidence predictions
  // should have larger errors (negative correlation).
  // Absolute error grows with volume, so also check against relative error
  // (|error| / actual, floored at 1 unit) — the fairer test of calibration.
  const absErr = records.map((r) => Math.abs(r.predicted - r.actual));
  const relErr = records.map((r) => Math.abs(r.predicted - r.actual) / Math.max(1, r.actual));
  const sorted = [...records].sort((a, b) => a.confidence - b.confidence);
  const third = Math.floor(sorted.length / 3);
  const tercile = (s) => {
    const m = regressionMetrics(s.map((r) => r.actual), s.map((r) => r.predicted));
    return {
      n: s.length,
      meanConfidence: s.reduce((a, r) => a + r.confidence, 0) / (s.length || 1),
      mae: m?.mae ?? null,
      wape: m?.wape ?? null,
      // Confidence is the forecast chance of a hit (±20% / ±2 units): compare.
      hitRate: m?.withinTolerance ?? null,
    };
  };
  const confidence = {
    spearmanConfidenceVsError: spearman(records.map((r) => r.confidence), absErr),
    spearmanConfidenceVsRelativeError: spearman(records.map((r) => r.confidence), relErr),
    low: tercile(sorted.slice(0, third)),
    mid: tercile(sorted.slice(third, 2 * third)),
    high: tercile(sorted.slice(2 * third)),
    overall: tercile(records),
  };
  return { byCategory, confidence };
}

function topFeatures(fit) {
  return model.rankFeatureImportance([...fit.featureImportances, 0, 0]);
}

/**
 * Synthetic benchmark: rolling-origin backtest. At each origin the model is
 * trained exactly like production (last 5 days, row cap) and then forecasts the
 * next 24 hours hour-by-hour. Ground truth tells us which hours were surges.
 */
async function evaluateForecastSynthetic(world, { origins } = {}) {
  const base = { areas: world.areas, orders: world.orders, categories: world.categories, festivalsByCity: world.festivalsByCity };
  const allRows = await model.buildTrainingRows({ ...base, now: world.end.getTime(), lookbackDays: world.days });
  const look = buildLookup(allRows);

  const originDays = origins ?? [7, 9, 11, 13].filter((d) => d < world.days && d >= world.warmupDays + 1);
  const records = [];
  const runs = [];
  let lastFit = null;

  for (const day of originDays) {
    const cutoff = world.start.getTime() + day * 24 * HOUR;
    const weekendFactorsByArea = weekendFactorsAt(world.areas, world.orders, () => cutoff);
    // The hourly pattern a production training run at the cutoff would store,
    // reused for the forecast day exactly as live predictions reuse it.
    const hourShares = model.computeHourShares({ ...base, now: cutoff, weekendFactorsByArea });
    const trainRows = await model.buildTrainingRows({ ...base, now: cutoff, lookbackDays: model.TRAIN_LOOKBACK_DAYS, weekendFactorsByArea, hourShares });
    const testRows = await model.buildTrainingRows({ ...base, now: cutoff + 24 * HOUR, lookbackDays: 1, weekendFactorsByArea, hourShares });
    const fit = train(trainRows, cutoff);
    lastFit = fit;
    const recs = predictRows(fit.model, testRows, look);
    for (const r of recs) {
      const h = Math.round((r.windowEnd.getTime() - world.start.getTime()) / HOUR) - 1;
      const t = world.truth.get(`${r.areaId}|${r.category}|${h}`);
      r.isSurge = t?.isSurge ?? false;
      // Oracle: knows the true demand rate for the hour, but not the random
      // noise on top of it. Its error is the floor no forecaster can beat.
      r.oracle = Math.round((t?.normal ?? 0) * (t?.multiplier ?? 1));
    }
    records.push(...recs);
    runs.push({ origin: new Date(cutoff), trainRows: fit.trainRows, availableRows: fit.availableRows, testRows: recs.length, trainMs: fit.trainMs, mae: regressionMetrics(recs.map((r) => r.actual), recs.map((r) => r.predicted)).mae });
  }

  const overall = scoreRecords(records);
  overall.oracle = regressionMetrics(records.map((r) => r.actual), records.map((r) => r.oracle));
  // Share of the achievable gain (best naive -> oracle) the model actually captures.
  const gap = overall.bestBaseline.mae - overall.oracle.mae;
  overall.achievableGainCaptured = gap > 0 ? (overall.bestBaseline.mae - overall.model.mae) / gap : null;
  const surgeHours = records.filter((r) => r.isSurge);
  const normalHours = records.filter((r) => !r.isSurge);

  // Early warning: if we flagged "surge next hour" whenever the forecast is
  // >= 1.5x the 5-day normal, how good would those flags be? Compared with
  // simply assuming the current hour's level persists.
  const flag = (value, r) => r.median5d > 0 && value >= 1.5 * r.median5d;
  const earlyWarning = {
    model: classificationMetrics(records.map((r) => ({ truth: r.isSurge, predicted: flag(r.predicted, r) }))),
    lastHourPersistence: classificationMetrics(records.map((r) => ({ truth: r.isSurge, predicted: flag(r.lastHour, r) }))),
  };

  return {
    setup: { origins: runs, horizonHours: 24, totalTestPredictions: records.length },
    ...overall,
    surgeHours: {
      model: regressionMetrics(surgeHours.map((r) => r.actual), surgeHours.map((r) => r.predicted)),
      lastHour: regressionMetrics(surgeHours.map((r) => r.actual), surgeHours.map((r) => r.lastHour)),
    },
    normalHours: {
      model: regressionMetrics(normalHours.map((r) => r.actual), normalHours.map((r) => r.predicted)),
      lastHour: regressionMetrics(normalHours.map((r) => r.actual), normalHours.map((r) => r.lastHour)),
    },
    earlyWarning,
    ...breakdowns(records),
    featureImportance: lastFit ? topFeatures(lastFit) : [],
  };
}

/**
 * Real data (MongoDB): per-store chronological hold-out. The first 70% of each
 * store's history trains the model, the last 30% is forecast. No surge labels
 * exist for real data, so this scores forecast accuracy only.
 */
async function evaluateForecastHoldout({ areas, orders, categories, festivalsByCity, trainFraction = 0.7 }) {
  const now = Date.now();
  const oldest = orders.reduce((m, o) => Math.min(m, new Date(o.placedAt).getTime()), now);
  const lookbackDays = Math.ceil((now - oldest) / (24 * HOUR)) + 1;

  const plainRows = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays });
  const look = buildLookup(plainRows);

  // Per-store chronological split; weekend factors only from the training part.
  const cutoffs = new Map();
  for (const area of areas) {
    const id = area._id.toString();
    const times = plainRows.filter((r) => r.areaId === id).map((r) => r.windowEnd.getTime());
    if (times.length < 10) continue;
    cutoffs.set(id, Math.min(...times) + trainFraction * (Math.max(...times) - Math.min(...times)));
  }
  const weekendFactorsByArea = weekendFactorsAt(areas, orders, (id) => cutoffs.get(id));
  // Hourly pattern from the training part of each store's history only.
  const trainOrders = orders.filter((o) => {
    const cutoff = cutoffs.get(o.areaId.toString());
    return cutoff !== undefined && new Date(o.placedAt).getTime() < cutoff;
  });
  const hourShares = model.computeHourShares({ areas, orders: trainOrders, categories, now, days: lookbackDays, weekendFactorsByArea });
  const allRows = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays, weekendFactorsByArea, hourShares });

  const trainRows = [];
  const testRows = [];
  for (const r of allRows) {
    const cutoff = cutoffs.get(r.areaId);
    if (cutoff === undefined) continue;
    (r.windowEnd.getTime() <= cutoff ? trainRows : testRows).push(r);
  }
  if (trainRows.length < 20 || testRows.length < 10) {
    return { skipped: true, reason: `Not enough order history (train rows ${trainRows.length}, test rows ${testRows.length})` };
  }

  const fit = train(trainRows, Math.max(...trainRows.map((r) => r.windowEnd.getTime())));
  const records = predictRows(fit.model, testRows, look);

  // Real histories often contain manual/simulated bursts (e.g. the "Simulate
  // surge" button) that no forecaster can anticipate and that dominate every
  // error metric at low volume. Report a second view without them.
  const trainMean = {};
  for (const r of trainRows) {
    const k = r.areaId;
    trainMean[k] = trainMean[k] || { sum: 0, n: 0 };
    trainMean[k].sum += r.label;
    trainMean[k].n++;
  }
  const isSpike = (r) => {
    const m = trainMean[r.areaId];
    const mean = m ? m.sum / m.n : 0;
    return r.actual > Math.max(20, 10 * mean);
  };
  const spikes = records.filter(isSpike);
  const calm = records.filter((r) => !isSpike(r));
  const totalUnits = records.reduce((a, r) => a + r.actual, 0);

  return {
    setup: { stores: new Set(testRows.map((r) => r.areaId)).size, trainRows: fit.trainRows, availableTrainRows: fit.availableRows, testRows: records.length, trainFraction },
    ...scoreRecords(records),
    withoutSpikes: {
      spikeHours: spikes.length,
      spikeShareOfUnits: totalUnits ? spikes.reduce((a, r) => a + r.actual, 0) / totalUnits : 0,
      largestSpike: spikes.reduce((a, r) => Math.max(a, r.actual), 0),
      ...scoreRecords(calm),
    },
    ...breakdowns(records),
    featureImportance: topFeatures(fit),
  };
}

module.exports = { evaluateForecastSynthetic, evaluateForecastHoldout };
