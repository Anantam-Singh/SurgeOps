/**
 * demandEnsemble.js
 * The demand forecaster (v5; v8 below): two different models trained on the same rows,
 * with their forecasts blended (v5–v8: 50/50; v9: a blend each run chooses).
 *
 *  - Gradient boosting (gbm.js): hundreds of small trees, each correcting the
 *    previous ones. Captures the non-linear effects, such as how a surge in
 *    the last hour carries into the next and the hour-of-day shape. Normally
 *    the absolute-loss version, which forecasts the median: what the accuracy
 *    metric rewards. While a surge is under way (last hour >= 1.5x normal, the
 *    app's surge rule) the next hour is right-skewed, since the surge may go
 *    on, and the median under-forecasts it; there a Poisson-loss version,
 *    which forecasts the mean, takes over.
 *  - Poisson GLM (poissonGlm.js): a log-linear model of the same inputs.
 *    Steady, hard to over-fit and multiplicative like demand itself.
 *
 * v8: both boosters learn demand as a multiple of the store's normal level for
 * the hour (units ÷ profileDemand, each row weighted by that level, which keeps
 * the absolute-error objective in units), then multiply back. A surge of 3x
 * normal looks the same at a store selling 2 units an hour as at one selling
 * 30, so every store's history teaches the trees about every other's; on raw
 * units the small trees had to rebuild "level × multiple" store by store.
 *
 * v9: the calm-hour blend is no longer fixed at 50/50. Each training run
 * holds out its last 48 hours, fits the models on the rest and picks the mix of
 * median booster, GLM and the plain normal level (profileDemand) that forecast
 * those hours best. Where demand is as regular as its normal level the mix
 * leans on that level and the learners stop adding noise; where it isn't (your
 * orders) it keeps the learners. Surge hours still go to the surge booster.
 *
 * Their errors differ, so the blend beats either alone. Benchmarks and
 * reasoning: docs/ML_Model_Decision_Log.pdf, reproducible with eval/research/.
 */

const { HistGradientBoosting } = require("./gbm");
const { PoissonGLM } = require("./poissonGlm");
const { FEATURE_NAMES } = require("./features");

const I = Object.fromEntries(FEATURE_NAMES.map((name, i) => [name, i]));

// Chosen from train/test error curves on the practice seeds: 400 small trees
// at a slow learning rate. Bigger trees or more of them only fit noise
// (training error keeps falling while test error rises).
const GBM_OPTIONS = {
  loss: "absolute",
  learningRate: 0.03,
  maxIter: 400,
  maxLeafNodes: 8,
  minSamplesLeaf: 20,
  l2: 1,
  maxBins: 64,
};
// The mean-forecasting booster used during surges: same trees, Poisson loss,
// fewer rounds (its error curve bottomed out at ~150).
const SURGE_GBM_OPTIONS = { ...GBM_OPTIONS, loss: "poisson", maxIter: 150 };
// Last hour ÷ normal at which the surge booster takes over: the app's surge
// rule (+50%). Cut surge-hour under-forecasting ~15% for ~0.6% more overall
// error on the practice seeds.
const SURGE_SWITCH = 1.5;
const GLM_OPTIONS = { alpha: 1e-4 };
// Calm-hour shares when a run has too little history to choose its own (v9),
// and the blend of every model before v9. In v5, 60/40 and 70/30 had ~0.3%
// lower overall error, but 50/50 forecast surge hours better.
const WEIGHTS = { gbm: 0.5, glm: 0.5, profile: 0 };
// v9: the calm-hour blend is chosen on the last 48 hours of each training run
// (24 h was noisier, 72 h no better on the practice seeds), in steps of 0.1,
// falling back to WEIGHTS when there is too little history to judge by.
const VALIDATION_HOURS = 48;
const BLEND_STEP = 0.1;
const MIN_VALIDATION_ROWS = 100;
const MIN_FIT_ROWS = 300;
// v6: share of the surge booster while surging (the GLM gets the rest). On the
// practice seeds going from 0.5 to 1 cut surge-hour error ~3% and surge
// under-forecasting ~5%, and lifted overall accuracy 0.15 points.
const SURGE_BOOST_WEIGHT = 1;
// Rows used to measure which inputs matter (permutation importance).
const IMPORTANCE_ROWS = 1000;
// "Hit" band the confidence refers to: within ±20% or ±2 units of the forecast,
// the same tolerance as the evaluation's hit rate.
const HIT_ABS = 2;
const HIT_REL = 0.2;

const safeLog = (v) => Math.log(Math.max(v, 1e-6));

// v8: the boosters' target is units ÷ this hour's normal level, floored so a
// near-empty hour can't blow the multiple up.
const RATIO_FLOOR = 0.25;
const ratioBase = (f) => Math.max(f[I.profileDemand], RATIO_FLOOR);

/**
 * The GLM's inputs: logs of the demand-like features, so effects multiply,
 * plus a smooth hour-of-day curve and one flag per category.
 */
function glmRow(f) {
  const hour = (2 * Math.PI * f[I.hourOfDay]) / 24;
  const cat = f[I.categoryIndex];
  return [
    safeLog(f[I.profileDemand] + 0.5),
    safeLog(f[I.recentVsProfile]),
    Math.log1p(Math.max(0, f[I.recentVelocity])),
    Math.log1p(Math.max(0, f[I.sameHourMedian])),
    safeLog(f[I.festivalMultiplier]),
    safeLog(f[I.weatherMultiplier]),
    f[I.isWeekend],
    Math.sin(hour),
    Math.cos(hour),
    cat === 0 ? 1 : 0,
    cat === 1 ? 1 : 0,
    cat === 2 ? 1 : 0,
    safeLog(f[I.priorVsProfile]),
    Math.log1p(Math.max(0, f[I.priorVelocity])),
  ];
}

function loadEnsemble(json) {
  return {
    gbm: HistGradientBoosting.load(json.gbm),
    surgeGbm: json.surgeGbm ? HistGradientBoosting.load(json.surgeGbm) : null,
    surgeSwitch: json.surgeSwitch ?? SURGE_SWITCH,
    glm: PoissonGLM.load(json.glm),
    weights: json.weights || WEIGHTS,
    // Models saved before v6 blended surge hours like any other.
    surgeBoostWeight: json.surgeBoostWeight ?? (json.weights || WEIGHTS).gbm,
    dispersion: json.dispersion ?? 0,
    // Models saved before v8 forecast units directly.
    target: json.target ?? "units",
  };
}

/** Both models' forecasts and their weighted average, per feature row. */
function predictParts(model, featureRows) {
  if (!featureRows.length) return [];
  let median = model.gbm.predict(featureRows);
  let mean = model.surgeGbm ? model.surgeGbm.predict(featureRows) : median;
  if (model.target === "ratio") {
    median = median.map((v, i) => v * ratioBase(featureRows[i]));
    mean = mean === median ? median : mean.map((v, i) => v * ratioBase(featureRows[i]));
  }
  const glm = model.glm.predict(featureRows.map(glmRow));
  const w = model.weights || WEIGHTS;
  const surgeWeight = model.surgeBoostWeight ?? w.gbm;
  return featureRows.map((f, i) => {
    const surging = f[I.recentVsProfile] >= model.surgeSwitch;
    const a = Math.max(0, surging ? mean[i] : median[i]);
    const b = Math.max(0, glm[i]);
    if (surging) return { gbm: a, glm: b, mean: surgeWeight * a + (1 - surgeWeight) * b };
    // Calm hours: median booster, GLM and (v9) the plain normal level.
    const wp = w.profile ?? 0;
    const normal = Math.max(0, f[I.profileDemand]);
    return { gbm: a, glm: b, mean: w.gbm * a + (1 - w.gbm - wp) * b + wp * normal };
  });
}

/**
 * Chance that the actual count lands within the hit band around the forecast,
 * if demand is negative-binomial around it: Poisson count noise plus an extra
 * spread (`dispersion`, set by calibrateDispersion). Checked against held-out
 * hit rates in the decision log: it is calibrated, so "70%" means about 7 in
 * 10 such forecasts land in the band.
 */
function hitProbability(mean, dispersion = 0) {
  const mu = Math.max(mean, 1e-6);
  const forecast = Math.max(0, Math.round(mean));
  const tolerance = Math.max(HIT_ABS, HIT_REL * forecast);
  const lo = Math.max(0, Math.ceil(forecast - tolerance));
  const hi = Math.floor(forecast + tolerance);
  // Walk the probability of 0, 1, 2, ... units in log space (no overflow at high volume).
  const r = dispersion > 1e-9 ? 1 / dispersion : null;
  let logP = r ? r * Math.log(r / (r + mu)) : -mu;
  let total = 0;
  for (let k = 0; k <= hi; k++) {
    if (k > 0) logP += r ? Math.log(((k - 1 + r) / k) * (mu / (r + mu))) : Math.log(mu / k);
    if (k >= lo) total += Math.exp(logP);
  }
  return Math.min(1, total);
}

function confidenceFor(mean, dispersion) {
  return Math.round(Math.min(0.99, Math.max(0.01, hitProbability(mean, dispersion))) * 100) / 100;
}

// Deterministic shuffle so importances don't change between identical runs.
function shuffled(values, seed) {
  const out = [...values];
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * How much the ensemble's error grows when one input is scrambled (permutation
 * importance), as shares summing to 1. Works for the whole ensemble, unlike
 * either model's own importance measure.
 */
function permutationImportance(model, X, y) {
  const step = Math.max(1, Math.floor(X.length / IMPORTANCE_ROWS));
  const rows = X.filter((_, i) => i % step === 0).slice(0, IMPORTANCE_ROWS);
  const labels = y.filter((_, i) => i % step === 0).slice(0, IMPORTANCE_ROWS);
  const mae = (feats) => {
    const p = predictParts(model, feats);
    return p.reduce((s, r, i) => s + Math.abs(r.mean - labels[i]), 0) / p.length;
  };
  const base = mae(rows);
  const raw = FEATURE_NAMES.map((_, f) => {
    const column = shuffled(rows.map((r) => r[f]), 1000 + f);
    return Math.max(0, mae(rows.map((r, i) => r.map((v, j) => (j === f ? column[i] : v)))) - base);
  });
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => (total > 0 ? v / total : 1 / raw.length));
}

const isHit = (forecastMean, actual) => {
  const f = Math.max(0, Math.round(forecastMean));
  return Math.abs(f - actual) <= Math.max(HIT_ABS, HIT_REL * f);
};

/**
 * The extra spread (beyond Poisson count noise) at which the confidence the
 * model would have stated on its training rows matches how often it actually
 * hit them. Matching the hit rate directly, instead of the error variance,
 * keeps rare huge surge misses from making every forecast look unsure: the
 * variance-based estimate read ~52% confidence against a ~66% hit rate on the
 * practice seeds, this one ~68% (decision log).
 */
function calibrateDispersion(predicted, y, weights, maxRows = 2000) {
  const step = Math.max(1, Math.floor(y.length / maxRows));
  const idx = [];
  for (let i = 0; i < y.length; i += step) idx.push(i);
  // Recent rows count more, like in training: they have full feature history
  // and look most like the hours being forecast now.
  const w = (i) => (weights ? weights[i] : 1);
  const totalW = idx.reduce((s, i) => s + w(i), 0);
  const target = idx.reduce((s, i) => s + (isHit(predicted[i], y[i]) ? w(i) : 0), 0) / totalW;
  const implied = (phi) => idx.reduce((s, i) => s + w(i) * hitProbability(predicted[i], phi), 0) / totalW;
  if (implied(0) <= target) return 0; // already no more confident than pure count noise
  let lo = 0, hi = 2;
  if (implied(hi) > target) return hi;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (implied(mid) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The median booster on multiples of normal and the GLM on units, for the rows given. */
function fitCalmModels(X, y, weights, gbmOptions, glmOptions) {
  const base = X.map(ratioBase);
  const gbm = new HistGradientBoosting(gbmOptions).fit(X, y.map((v, i) => v / base[i]), { weights: base.map((b, i) => b * (weights ? weights[i] : 1)) });
  const glm = new PoissonGLM(glmOptions).fit(X.map(glmRow), y, { weights });
  return { gbm, glm };
}

/**
 * v9: the calm-hour blend that forecast the last VALIDATION_HOURS of training
 * best, with the models fitted on the hours before. `times`: each row's window
 * end (ms). Returns { gbm, glm, profile } shares summing to 1, or `fallback`
 * when either part would be too small to judge by.
 */
function chooseCalmBlend(X, y, { weights, times, gbmOptions = GBM_OPTIONS, glmOptions = GLM_OPTIONS, fallback = WEIGHTS } = {}) {
  if (!times || times.length !== X.length) return { ...fallback, chosenOn: 0 };
  const cut = times.reduce((m, t) => Math.max(m, t), -Infinity) - VALIDATION_HOURS * 3600 * 1000;
  const fit = [], val = [];
  times.forEach((t, i) => (t <= cut ? fit : val).push(i));
  const calm = val.filter((i) => X[i][I.recentVsProfile] < SURGE_SWITCH);
  if (fit.length < MIN_FIT_ROWS || calm.length < MIN_VALIDATION_ROWS) return { ...fallback, chosenOn: 0 };
  // Recency weights re-based on the newest fitted row, as a run ending there would have them.
  const wMax = weights ? fit.reduce((m, i) => Math.max(m, weights[i]), 0) || 1 : 1;
  const { gbm, glm } = fitCalmModels(fit.map((i) => X[i]), fit.map((i) => y[i]), weights ? fit.map((i) => weights[i] / wMax) : null, gbmOptions, glmOptions);
  const rows = calm.map((i) => X[i]);
  const med = gbm.predict(rows).map((v, k) => Math.max(0, v * ratioBase(rows[k])));
  const lin = glm.predict(rows.map(glmRow)).map((v) => Math.max(0, v));
  const normal = rows.map((f) => Math.max(0, f[I.profileDemand]));
  const steps = Math.round(1 / BLEND_STEP);
  let best = Infinity, choice = fallback;
  for (let a = 0; a <= steps; a++) {
    for (let c = 0; c <= steps - a; c++) {
      const wg = a / steps, wp = c / steps;
      let err = 0;
      for (let k = 0; k < rows.length; k++) err += Math.abs(Math.round(wg * med[k] + (1 - wg - wp) * lin[k] + wp * normal[k]) - y[calm[k]]);
      if (err < best - 1e-9) { best = err; choice = { gbm: wg, glm: (steps - a - c) / steps, profile: wp }; }
    }
  }
  return { ...choice, chosenOn: calm.length };
}

/**
 * Trains both models. `weights` lets recent rows count more; `times` (each
 * row's window end, ms) lets v9 choose the calm-hour blend on the latest hours.
 * Returns a plain-JSON model plus feature importances.
 */
function fitEnsemble(X, y, { weights, times, gbmOptions = GBM_OPTIONS, glmOptions = GLM_OPTIONS, blend } = {}) {
  const chosen = blend ? { ...blend, chosenOn: 0 } : chooseCalmBlend(X, y, { weights, times, gbmOptions, glmOptions });
  const { chosenOn, ...calmBlend } = chosen;
  // Boosters: the multiple of normal, rows weighted by their normal level.
  const base = X.map(ratioBase);
  const ratio = y.map((v, i) => v / base[i]);
  const ratioWeights = base.map((b, i) => b * (weights ? weights[i] : 1));
  const gbm = new HistGradientBoosting(gbmOptions).fit(X, ratio, { weights: ratioWeights });
  const surgeGbm = new HistGradientBoosting({ ...gbmOptions, ...SURGE_GBM_OPTIONS }).fit(X, ratio, { weights: ratioWeights });
  const glm = new PoissonGLM(glmOptions).fit(X.map(glmRow), y, { weights });
  const json = {
    gbm: gbm.toJSON(),
    surgeGbm: surgeGbm.toJSON(),
    surgeSwitch: SURGE_SWITCH,
    surgeBoostWeight: SURGE_BOOST_WEIGHT,
    glm: glm.toJSON(),
    weights: calmBlend,
    blendChosenOn: chosenOn, // calm validation rows behind the blend (0: default used)
    target: "ratio",
  };
  const loaded = loadEnsemble(json);
  json.dispersion = calibrateDispersion(predictParts(loaded, X).map((p) => p.mean), y, weights);
  const featureImportances = permutationImportance(loaded, X, y);
  return { modelJSON: json, featureImportances };
}

module.exports = {
  fitEnsemble,
  loadEnsemble,
  predictParts,
  permutationImportance,
  hitProbability,
  confidenceFor,
  calibrateDispersion,
  chooseCalmBlend,
  glmRow,
  GBM_OPTIONS,
  SURGE_GBM_OPTIONS,
  SURGE_SWITCH,
  SURGE_BOOST_WEIGHT,
  GLM_OPTIONS,
  WEIGHTS,
  RATIO_FLOOR,
  VALIDATION_HOURS,
};
