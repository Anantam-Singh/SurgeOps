const test = require("node:test");
const assert = require("node:assert/strict");

const { HistGradientBoosting, weightedMedian, binEdges, binOf } = require("../src/engine/ml/gbm");
const { PoissonGLM } = require("../src/engine/ml/poissonGlm");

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

test("Poisson GLM recovers a log-linear demand curve", () => {
  const rand = rng(4);
  const X = [], y = [];
  for (let i = 0; i < 3000; i++) {
    const x = 2 * rand();
    X.push([x]);
    y.push(poisson(rand, Math.exp(0.5 + 0.8 * x)));
  }
  const glm = new PoissonGLM().fit(X, y);
  for (const x of [0.2, 1, 1.8]) {
    const [p] = glm.predict([[x]]);
    const truth = Math.exp(0.5 + 0.8 * x);
    assert.ok(Math.abs(p - truth) / truth < 0.06, `x=${x}: ${p} vs ${truth}`);
  }
  const copy = PoissonGLM.load(JSON.parse(JSON.stringify(glm.toJSON())));
  assert.deepEqual(copy.predict([[1]]), glm.predict([[1]]));
});

test("Poisson GLM forecasts are never negative and survive a constant column", () => {
  const X = Array.from({ length: 50 }, (_, i) => [i % 5, 1]);
  const y = X.map(([a]) => a);
  const glm = new PoissonGLM().fit(X, y);
  for (const p of glm.predict([[0, 1], [4, 1], [-50, 1]])) assert.ok(p >= 0 && Number.isFinite(p));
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
  const [low, high] = ensemble.predictParts(m, [X[0].map((v, j) => (j === iProfile ? 3 : v)), X[0].map((v, j) => (j === iProfile ? 18 : v))]);
  assert.ok(low.mean < 6 && high.mean > 13, `${low.mean} / ${high.mean}`);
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

test("the surge booster takes over once the last hour ran 1.5x above normal", () => {
  const glmRow = ensemble.glmRow(FEATURE_NAMES.map(() => 1));
  const m = ensemble.loadEnsemble({
    gbm: { options: { loss: "absolute" }, baseline: 5, trees: [], gains: [] }, // always 5
    surgeGbm: { options: { loss: "poisson" }, baseline: Math.log(9), trees: [], gains: [] }, // always 9
    glm: { options: {}, mean: glmRow.map(() => 0), sd: glmRow.map(() => 1), beta: [Math.log(7), ...glmRow.map(() => 0)] }, // always 7
    weights: { gbm: 0.5, glm: 0.5 },
  });
  const ratio = FEATURE_NAMES.indexOf("recentVsProfile");
  const row = (r) => FEATURE_NAMES.map((_, j) => (j === ratio ? r : 1));
  // A model saved before v6 (no surgeBoostWeight) blends surge hours 50/50.
  const [calm, surging] = ensemble.predictParts(m, [row(1.2), row(1.5)]);
  assert.equal(calm.mean, 6); // (median booster 5 + GLM 7) / 2
  assert.ok(Math.abs(surging.mean - 8) < 1e-9); // (mean booster 9 + GLM 7) / 2
  // v6: while surging the surge booster carries the whole forecast.
  const v6 = { ...m, surgeBoostWeight: ensemble.SURGE_BOOST_WEIGHT };
  const [calm6, surging6] = ensemble.predictParts(v6, [row(1.2), row(1.5)]);
  assert.equal(calm6.mean, 6);
  assert.ok(Math.abs(surging6.mean - 9) < 1e-9);
});

test("v8 boosters forecast a multiple of normal; models saved before v8 forecast units", () => {
  const glmRow = ensemble.glmRow(FEATURE_NAMES.map(() => 1));
  const json = {
    gbm: { options: { loss: "absolute" }, baseline: 1.2, trees: [], gains: [] }, // always 1.2
    surgeGbm: { options: { loss: "poisson" }, baseline: Math.log(2), trees: [], gains: [] }, // always 2
    glm: { options: {}, mean: glmRow.map(() => 0), sd: glmRow.map(() => 1), beta: [Math.log(7), ...glmRow.map(() => 0)] }, // always 7
    weights: { gbm: 0.5, glm: 0.5 },
    surgeBoostWeight: 1,
  };
  const ratio = FEATURE_NAMES.indexOf("recentVsProfile");
  const profile = FEATURE_NAMES.indexOf("profileDemand");
  const row = (r, p) => FEATURE_NAMES.map((_, j) => (j === ratio ? r : j === profile ? p : 1));
  const v8 = ensemble.loadEnsemble({ ...json, target: "ratio" });
  const [calm, surging, empty] = ensemble.predictParts(v8, [row(1, 10), row(2, 10), row(1, 0)]);
  assert.ok(Math.abs(calm.gbm - 12) < 1e-9 && Math.abs(calm.mean - 9.5) < 1e-9); // 1.2 x normal 10, blended with GLM 7
  assert.ok(Math.abs(surging.mean - 20) < 1e-9); // surge booster: 2 x normal
  assert.ok(Math.abs(empty.gbm - 1.2 * ensemble.RATIO_FLOOR) < 1e-9); // an empty hour is floored, not zeroed
  const old = ensemble.loadEnsemble(json);
  assert.equal(old.target, "units");
  assert.ok(Math.abs(ensemble.predictParts(old, [row(1, 10)])[0].gbm - 1.2) < 1e-9);
});

test("v8 boosters learn one multiple across store sizes", () => {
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
  const { modelJSON } = ensemble.fitEnsemble(X, y);
  assert.equal(modelJSON.target, "ratio");
  const m = ensemble.loadEnsemble(modelJSON);
  const [small, big] = ensemble.predictParts(m, [X[0], X[3]]);
  assert.ok(Math.abs(small.gbm / 2 - 1.5) < 0.02 && Math.abs(big.gbm / 40 - 1.5) < 0.02, `${small.gbm} / ${big.gbm}`);
});

test("v9 picks the calm-hour blend that forecast the last 48 hours best", () => {
  // Demand ran at twice the normal level until the last 48 hours, then at the
  // normal level: models fitted on the earlier hours forecast double, and only
  // the plain normal level gets the held-out hours right.
  const iProfile = FEATURE_NAMES.indexOf("profileDemand");
  const iRatio = FEATURE_NAMES.indexOf("recentVsProfile");
  const hour = 3600 * 1000;
  const X = [], y = [], times = [];
  for (let i = 0; i < 24 * 20; i++) {
    for (let s = 0; s < 3; s++) { // three series: 3 x 48 = 144 rows in the last 48 hours
      const f = FEATURE_NAMES.map((_, j) => ((i * 7 + j * 13 + s * 5) % 11) / 10 + 0.5); // unrelated wiggle in every input
      f[iProfile] = 4 + s * 6 + (i % 24);
      f[iRatio] = 1;
      X.push(f);
      y.push(i < 24 * 18 ? 2 * f[iProfile] : f[iProfile]);
      times.push(i * hour);
    }
  }
  const chosen = ensemble.chooseCalmBlend(X, y, { times });
  assert.equal(chosen.chosenOn, 144);
  assert.equal(chosen.profile, 1, JSON.stringify(chosen));
  assert.ok(Math.abs(chosen.gbm + chosen.glm + chosen.profile - 1) < 1e-9);
  // Too little history to judge by: the default 50/50.
  const few = ensemble.chooseCalmBlend(X.slice(0, 300), y.slice(0, 300), { times: times.slice(0, 300) });
  assert.deepEqual(few, { ...ensemble.WEIGHTS, chosenOn: 0 });
  // The chosen shares end up in the model and its forecast.
  const { modelJSON } = ensemble.fitEnsemble(X, y, { times });
  assert.equal(modelJSON.weights.profile, chosen.profile);
  const [p] = ensemble.predictParts(ensemble.loadEnsemble(modelJSON), [X[5]]);
  assert.ok(Math.abs(p.mean - (chosen.gbm * p.gbm + chosen.glm * p.glm + chosen.profile * X[5][iProfile])) < 1e-9);
});
