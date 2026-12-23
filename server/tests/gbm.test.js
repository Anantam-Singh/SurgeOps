const test = require("node:test");
const assert = require("node:assert/strict");

const { HistGradientBoosting, weightedMedian, binEdges, binOf } = require("../src/engine/ml/gbm");

// Small deterministic PRNG so every run sees the same data.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(rand, lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(); } while (p > L);
  return k - 1;
}

test("weightedMedian returns the weighted middle value", () => {
  assert.equal(weightedMedian([1, 2, 3], [1, 1, 1]), 2);
  assert.equal(weightedMedian([1, 2, 3], [1, 1, 10]), 3);
});

test("binEdges puts thresholds between distinct values and binOf finds the bin", () => {
  const edges = binEdges([1, 1, 2, 3, 3], 64);
  assert.deepEqual(edges, [1.5, 2.5]);
  assert.equal(binOf(edges, 1), 0);
  assert.equal(binOf(edges, 2), 1);
  assert.equal(binOf(edges, 9), 2);
  // Many distinct values are capped at maxBins bins.
  const many = Array.from({ length: 1000 }, (_, i) => i);
  assert.ok(binEdges(many, 16).length <= 15);
});

test("absolute-loss boosting learns a step and forecasts the median", () => {
  const rand = rng(1);
  const X = [], y = [];
  for (let i = 0; i < 400; i++) {
    const x = rand();
    X.push([x, rand()]); // second feature is pure noise
    y.push(x < 0.5 ? 2 : 10);
  }
  const m = new HistGradientBoosting({ loss: "absolute", maxIter: 100, learningRate: 0.2, minSamplesLeaf: 10 }).fit(X, y);
  const [low, high] = m.predict([[0.2, 0.5], [0.8, 0.5]]);
  assert.ok(Math.abs(low - 2) < 0.3, `low ${low}`);
  assert.ok(Math.abs(high - 10) < 0.3, `high ${high}`);
  const [informative, noise] = m.featureImportance();
  assert.ok(informative > 0.9 && noise < 0.1);
});

test("poisson boosting with an offset learns the multiplier on top of it", () => {
  const rand = rng(2);
  const X = [], y = [], offset = [];
  for (let i = 0; i < 2000; i++) {
    const festival = rand() < 0.5 ? 1 : 0;
    const base = 2 + 8 * rand();
    X.push([festival]);
    offset.push(base);
    y.push(poisson(rand, base * (festival ? 2 : 1)));
  }
  const m = new HistGradientBoosting({ loss: "poisson", maxIter: 200, learningRate: 0.1, minSamplesLeaf: 20 }).fit(X, y, { offset });
  const [plain, fest] = m.predict([[0], [1]], { offset: [5, 5] });
  assert.ok(Math.abs(plain - 5) < 0.4, `plain ${plain}`);
  assert.ok(Math.abs(fest - 10) < 0.8, `festival ${fest}`);
});

test("a saved boosting model predicts exactly like the original", () => {
  const rand = rng(3);
  const X = Array.from({ length: 200 }, () => [rand(), rand(), rand()]);
  const y = X.map(([a, b]) => Math.round(10 * a + 3 * b));
  const m = new HistGradientBoosting({ maxIter: 30 }).fit(X, y);
  const copy = HistGradientBoosting.load(JSON.parse(JSON.stringify(m.toJSON())));
  assert.deepEqual(copy.predict(X), m.predict(X));
});

const ensemble = require("../src/engine/ml/demandEnsemble");
const model = require("../src/engine/ml/demandForecastModel");
const { FEATURE_NAMES } = require("../src/engine/ml/features");

test("hitProbability matches the negative binomial / Poisson maths", () => {
  // Reference values from scipy.stats (poisson / nbinom cdf).
  const cases = [[0.3, 0, 0.9964], [3.4, 0, 0.83717], [12.6, 0, 0.51024], [12.6, 0.06, 0.39571], [55, 0.06, 0.54738], [400, 0.1, 0.47165]];
  for (const [mean, phi, expected] of cases) {
    assert.ok(Math.abs(ensemble.hitProbability(mean, phi) - expected) < 1e-4, `${mean}/${phi}`);
  }
  assert.equal(ensemble.confidenceFor(12.6, 0), 0.51);
});

test("calibrateDispersion makes the stated confidence match the hit rate", () => {
  const rand = rng(5);
  const predicted = [], y = [];
  for (let i = 0; i < 3000; i++) {
    const mu = 2 + 30 * rand();
    predicted.push(mu);
    // Noisier than Poisson: the rate itself wobbles ±40%.
    y.push(poisson(rand, mu * (0.6 + 0.8 * rand())));
  }
  const phi = ensemble.calibrateDispersion(predicted, y);
  assert.ok(phi > 0);
  const stated = predicted.reduce((s, m) => s + ensemble.hitProbability(m, phi), 0) / predicted.length;
  const actual = predicted.filter((m, i) => Math.abs(Math.round(m) - y[i]) <= Math.max(2, 0.2 * Math.round(m))).length / predicted.length;
  assert.ok(Math.abs(stated - actual) < 0.01, `stated ${stated} vs actual ${actual}`);
});

test("the ensemble trains end to end and ranks the informative input first", () => {
  const rand = rng(6);
  const iProfile = FEATURE_NAMES.indexOf("profileDemand");
  const X = [], y = [];
  for (let i = 0; i < 600; i++) {
    const f = FEATURE_NAMES.map(() => 1 + rand());
    f[FEATURE_NAMES.indexOf("categoryIndex")] = i % 3;
    f[FEATURE_NAMES.indexOf("hourOfDay")] = i % 24;
    f[iProfile] = 1 + 20 * rand();
    X.push(f);
    y.push(poisson(rand, f[iProfile]));
  }
  const { modelJSON, featureImportances } = ensemble.fitEnsemble(X, y);
  const m = ensemble.loadEnsemble(JSON.parse(JSON.stringify(modelJSON)));
  const [low, high] = ensemble.predictDemand(m, [X[0].map((v, j) => (j === iProfile ? 3 : v)), X[0].map((v, j) => (j === iProfile ? 18 : v))]);
  assert.ok(low < 6 && high > 13, `${low} / ${high}`);
  const top = featureImportances.indexOf(Math.max(...featureImportances));
  assert.equal(FEATURE_NAMES[top], "profileDemand");
  const [f] = model.forecastWithModel(m, [X[0]]);
  assert.ok(Number.isInteger(f.predictedDemand) && f.confidence > 0 && f.confidence < 1);
});

test("recency weights halve every half-life and never exceed 1", () => {
  const now = Date.UTC(2026, 0, 10);
  const day = 24 * 3600 * 1000;
  const [w0, w5, w10] = model.recencyWeights(
    [0, 5, 10].map((d) => ({ windowEnd: new Date(now - d * day) })),
    now
  );
  assert.equal(w0, 1);
  assert.ok(Math.abs(w5 - 0.5) < 1e-9 && Math.abs(w10 - 0.25) < 1e-9);
});

test("the forecast averages both boosters, as multiples of the normal level", () => {
  const m = ensemble.loadEnsemble({
    median: { options: { loss: "absolute" }, baseline: 1, trees: [], gains: [] }, // always 1x normal
    mean: { options: { loss: "poisson" }, baseline: Math.log(2), trees: [], gains: [] }, // always 2x normal
  });
  const profile = FEATURE_NAMES.indexOf("profileDemand");
  const row = (p) => FEATURE_NAMES.map((_, j) => (j === profile ? p : 1));
  const shared = require("../src/engine/ml/sharedModels").hourly;
  const others = (f) => (shared.median.predict([f])[0] + shared.mean.predict([f])[0]) / 2;
  const [ten, empty] = ensemble.predictDemand(m, [row(10), row(0)]);
  assert.ok(Math.abs(ten - 10 * (1.5 + others(row(10))) / 2) < 1e-9); // half its own 1.5x, half the shared models'
  assert.ok(Math.abs(empty - ensemble.RATIO_FLOOR * (1.5 + others(row(0))) / 2) < 1e-9); // an empty hour is floored, not zeroed
});

test("the boosters learn one multiple across store sizes", () => {
  // Every store sells 1.5x its normal level whatever its size: in units the
  // trees would need a split per size; as a multiple it is one constant.
  const iProfile = FEATURE_NAMES.indexOf("profileDemand");
  const X = [], y = [];
  for (let i = 0; i < 400; i++) {
    const f = FEATURE_NAMES.map(() => 1);
    f[iProfile] = [2, 5, 20, 40][i % 4];
    X.push(f);
    y.push(1.5 * f[iProfile]);
  }
  const { median, mean } = ensemble.loadEnsemble(ensemble.fitEnsemble(X, y).modelJSON);
  for (const booster of [median, mean]) for (const v of booster.predict([X[0], X[3]])) assert.ok(Math.abs(v - 1.5) < 0.02, `${v}`);
});

test("a rush of many shoppers is expected to go on, one big basket isn't", () => {
  const flat = { options: { loss: "absolute" }, baseline: 1, trees: [], gains: [] };
  const m = ensemble.loadEnsemble({ median: flat, mean: { ...flat, options: { loss: "poisson" }, baseline: 0 } });
  // 55 units in an hour that normally sells 1.
  const sample = (sold) => FEATURE_NAMES.map((n) => ({ profileDemand: 1, recentVelocity: sold, recentVsProfile: (sold + 1) / 2 })[n] ?? 0);
  const next = (sold, shoppers) => model.forecastWithModel(m, [sample(sold)], [shoppers])[0].predictedDemand;
  assert.equal(next(55, 24), 28); // normal + half of the 54 above it
  assert.ok(next(55, 1) < 10);
  assert.ok(next(3, 12) < 3); // busy, but not four times normal
});
