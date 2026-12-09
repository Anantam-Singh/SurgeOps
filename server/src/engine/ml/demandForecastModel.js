/**
 * demandForecastModel.js
 * A real, trained ML model (random forest regression) that predicts near-future
 * demand for an area/category from historical order data. Used by
 * modules/recommendations/recommendation.service.js to make transfer quantities
 * forward-looking, and its output (predictedDemand/confidence/topFeatures) is
 * fed into the AI reasoning layer so explanations are grounded in what the
 * model actually learned, not just the raw deficit math.
 */

const path = require("path");
const { Worker } = require("worker_threads");
const { RandomForestRegression } = require("ml-random-forest");

const areaRepository = require("../../modules/areas/area.repository");
const productRepository = require("../../modules/products/product.repository");
const festivalRepository = require("../../modules/events/festival.repository");
const { WEATHER_CATEGORY_IMPACT } = require("../enrichers/weatherEnricher");
const { buildFeatureVector, FEATURE_NAMES } = require("./features");

const MODEL_VERSION = "rf_demand_v1";
const WINDOW_MINUTES = 60;
// Bucketing is also synchronous, unindexed array scanning (buildTrainingRows) —
// at 10 days x many areas/orders this alone measured ~10.7s. 5 days still
// captures a full weekday/weekend cycle and is the more relevant recent signal
// anyway, while roughly halving that cost.
const TRAIN_LOOKBACK_DAYS = 5;
const MIN_TRAINING_ROWS = 20;
// Training is synchronous CPU-bound work on Node's single thread — it blocks
// every other request while it runs. ml-cart's split-finding scales far worse
// than linearly with row count in practice (empirically ~900ms at 300 rows,
// ~2.3s at 500, ~20s at 1000, timing out well before 1500) regardless of
// maxDepth, so the row cap is what actually keeps this safe — not depth alone.
// These bounds keep a single training run around ~1-1.5s no matter how much
// order history accumulates across accounts.
// Accuracy tuning: more trees cut prediction variance and a deeper tree with a
// smaller leaf floor captures the diurnal/weekend interactions the shallower
// forest under-fit, while a larger row cap feeds them more of the real history.
// Measured ~2-3s per run on the seeded data — still well inside the 30-min
// retrain cadence and startup budget.
const MAX_TRAINING_ROWS = 700;
const N_ESTIMATORS = 60;
const TREE_OPTIONS = { maxDepth: 16, minNumSamples: 3 };

const state = {
  model: null,
  trained: false,
  sampleCount: 0,
  lastTrainedAt: null,
  topFeatures: [],
  categoryIndex: {},
};

function sumQtyForCategory(orders, category) {
  let total = 0;
  for (const order of orders) {
    for (const item of order.items) {
      if (item.category === category) total += item.qty;
    }
  }
  return total;
}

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

function weatherMultiplierFromOrders(orders, category) {
  const counts = {};
  for (const order of orders) {
    const condition = order.metadata?.weatherAtOrder?.condition;
    if (condition) counts[condition] = (counts[condition] || 0) + 1;
  }
  const topCondition = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  if (!topCondition) return 1;
  const impact = WEATHER_CATEGORY_IMPACT[topCondition];
  return impact && impact.category === category ? impact.multiplier : 1;
}

function computeConfidence(perTreeValues) {
  const values = Array.from(perTreeValues);
  if (values.length === 0) return 0.5;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  const relStd = mean > 0 ? std / mean : std;
  const confidence = 1 / (1 + relStd);
  return Math.round(Math.max(0.3, Math.min(0.95, confidence)) * 100) / 100;
}

// Train the forest in a worker thread so the CPU-bound fit never blocks the main
// event loop / incoming requests. Resolves with the serialized model and its
// feature importances; rejects on worker error so the caller keeps the previous
// model rather than a half-built one.
function trainInWorker(X, y, options) {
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
    worker.postMessage({ X, y, options });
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
async function buildTrainingRows({ areas, orders, categories, festivalsByCity }) {
  const rows = [];
  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const now = Date.now();
  const totalBuckets = Math.floor((TRAIN_LOOKBACK_DAYS * 24 * 60) / WINDOW_MINUTES);

  const ordersByArea = new Map();
  for (const order of orders) {
    const list = ordersByArea.get(order.areaId);
    if (list) list.push(order);
    else ordersByArea.set(order.areaId, [order]);
  }

  for (const area of areas) {
    const areaOrders = ordersByArea.get(area._id.toString()) || [];
    const festivals = festivalsByCity[area.city] || [];

    // Pre-aggregate each order into its hourly bucket (bucket 1 = most recent).
    const bucketQty = new Map(); // bucket -> Map(category -> qty)
    const bucketOrderCount = new Map(); // bucket -> order count
    const bucketWeather = new Map(); // bucket -> {condition: count}
    for (const order of areaOrders) {
      const age = now - new Date(order.placedAt).getTime();
      if (age < 0) continue;
      const b = Math.floor(age / windowMs) + 1;
      if (b > totalBuckets + 1) continue; // +1: bucket N+1 feeds bucket N's recentVelocity

      bucketOrderCount.set(b, (bucketOrderCount.get(b) || 0) + 1);

      let qtyMap = bucketQty.get(b);
      if (!qtyMap) {
        qtyMap = new Map();
        bucketQty.set(b, qtyMap);
      }
      for (const item of order.items) {
        qtyMap.set(item.category, (qtyMap.get(item.category) || 0) + item.qty);
      }

      const condition = order.metadata?.weatherAtOrder?.condition;
      if (condition) {
        let weather = bucketWeather.get(b);
        if (!weather) {
          weather = {};
          bucketWeather.set(b, weather);
        }
        weather[condition] = (weather[condition] || 0) + 1;
      }
    }

    const weatherMultiplierFor = (b, category) => {
      const counts = bucketWeather.get(b);
      if (!counts) return 1;
      const topCondition = Object.keys(counts).sort((a, c) => counts[c] - counts[a])[0];
      const impact = WEATHER_CATEGORY_IMPACT[topCondition];
      return impact && impact.category === category ? impact.multiplier : 1;
    };

    for (const category of categories) {
      const categoryIndex = getCategoryIndex(category);

      for (let b = totalBuckets; b >= 1; b--) {
        // Skip fully empty buckets so the forest isn't trained on wall-to-wall zeros
        // from before the area had any order history.
        if (!bucketOrderCount.get(b) && !bucketOrderCount.get(b + 1)) continue;

        const end = new Date(now - (b - 1) * windowMs);
        const label = bucketQty.get(b)?.get(category) ?? 0;
        const recentVelocity = bucketQty.get(b + 1)?.get(category) ?? 0;

        const features = buildFeatureVector({
          referenceTime: end,
          area,
          categoryIndex,
          weatherMultiplier: weatherMultiplierFor(b, category),
          festivalMultiplier: festivalMultiplierAt(festivals, category, end),
          recentVelocity,
        });

        rows.push({ features, label });
      }
    }
  }

  return rows;
}

async function trainFromDatabase() {
  const surgeService = require("../../modules/surges/surge.service");

  const areas = await areaRepository.findAll({});
  const categories = await resolveCategories();

  const lookbackMs = TRAIN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const ordersByArea = await Promise.all(
    areas.map((area) =>
      surgeService.fetchRelevantOrders(area._id.toString(), Math.ceil(lookbackMs / 60000))
    )
  );
  const orders = ordersByArea.flat();

  const cities = [...new Set(areas.map((a) => a.city))];
  const festivalLists = await Promise.all(cities.map((city) => festivalRepository.findAll({ city })));
  const festivalsByCity = Object.fromEntries(cities.map((city, i) => [city, festivalLists[i]]));

  const allRows = await buildTrainingRows({ areas, orders, categories, festivalsByCity });

  if (allRows.length < MIN_TRAINING_ROWS) {
    state.trained = false;
    state.sampleCount = allRows.length;
    return getStatus();
  }

  const rows = sampleRows(allRows, MAX_TRAINING_ROWS);
  const X = rows.map((r) => r.features);
  const y = rows.map((r) => r.label);

  const options = {
    nEstimators: N_ESTIMATORS,
    seed: 42,
    maxFeatures: 0.8,
    replacement: true,
    treeOptions: TREE_OPTIONS,
    // We never call predictOOB() — confidence comes from per-tree variance via
    // predictionValues() instead — and OOB collection can throw on small/unlucky
    // bagging splits (empty out-of-bag set for a tree), so skip it entirely.
    noOOB: true,
  };

  // Fit off the main thread; load the serialized result back here for serving.
  const { modelJSON, featureImportances } = await trainInWorker(X, y, options);

  state.model = RandomForestRegression.load(modelJSON);
  state.trained = true;
  state.sampleCount = rows.length;
  state.lastTrainedAt = new Date();
  state.topFeatures = rankFeatureImportance(featureImportances);

  return getStatus();
}

/**
 * Live prediction for one area/category, built from the same orders the
 * caller already has on hand (avoids a duplicate DB round-trip).
 */
async function predictForAreaCategory({ area, category, orders, referenceTime = new Date() }) {
  if (!state.trained || !state.model) {
    return { predictedDemand: null, confidence: null, topFeatures: [], modelVersion: MODEL_VERSION, trained: false };
  }

  const windowMs = WINDOW_MINUTES * 60 * 1000;
  const end = referenceTime;
  const start = new Date(end.getTime() - windowMs);
  const prevStart = new Date(start.getTime() - windowMs);

  const currentBucketOrders = orders.filter((o) => o.placedAt >= start && o.placedAt < end);
  const prevBucketOrders = orders.filter((o) => o.placedAt >= prevStart && o.placedAt < start);

  const recentVelocity = sumQtyForCategory(currentBucketOrders, category);
  const weatherMultiplier = weatherMultiplierFromOrders(currentBucketOrders, category);

  const festivals = await festivalRepository.findAll({ city: area.city });
  const festivalMultiplier = festivalMultiplierAt(festivals, category, end);

  const features = buildFeatureVector({
    referenceTime: end,
    area,
    categoryIndex: getCategoryIndex(category),
    weatherMultiplier,
    festivalMultiplier,
    recentVelocity,
  });

  const predictedDemand = Math.max(0, Math.round(state.model.predict([features])[0]));
  const perTreeValues = state.model.predictionValues([features]).getRow(0);
  const confidence = computeConfidence(perTreeValues);

  return {
    predictedDemand,
    confidence,
    topFeatures: state.topFeatures.slice(0, 3),
    modelVersion: MODEL_VERSION,
    trained: true,
  };
}

function getStatus() {
  return {
    trained: state.trained,
    sampleCount: state.sampleCount,
    lastTrainedAt: state.lastTrainedAt,
    topFeatures: state.topFeatures.slice(0, 5),
    modelVersion: MODEL_VERSION,
  };
}

module.exports = { trainFromDatabase, predictForAreaCategory, getStatus };
