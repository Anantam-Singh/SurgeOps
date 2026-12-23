/**
 * demandEnsemble.js
 * The demand forecaster (v12): two gradient boosting models (gbm.js) trained on
 * the same rows, forecasts averaged, and then averaged with the same pair taught
 * on other shops (sharedModels.js).
 *
 *  - The median booster (absolute loss) forecasts the middle outcome. It has the
 *    lowest error in ordinary hours but falls short when a shop is busy, because
 *    demand can jump far higher than it can drop.
 *  - The mean booster (Poisson loss) forecasts the average outcome, so those
 *    jumps pull it up. It is the better one in busy hours.
 *
 * Both learn demand as a multiple of the store's normal level for the hour
 * (units ÷ profileDemand, each row weighted by that level, which keeps the error
 * in units), then multiply back. A surge of 3x normal looks the same at a store
 * selling 2 units an hour as at one selling 30, so every store's history teaches
 * the trees about every other's.
 *
 * The shared pair steadies what two weeks of one network can teach: it cut the
 * error ~1% on stores in cities it had never seen, and ~0.3% on US baskets
 * (eval/research/r9).
 *
 * v11 was chosen on real supermarket baskets out of 28 models (eval/research/r7).
 * Until v10 the calm hours also used a Poisson GLM and a blend picked on each
 * run's last 48 hours; on real sales the plain average did better without them.
 * Earlier decisions: docs/ML_Model_Decision_Log.pdf.
 */

const { HistGradientBoosting } = require("./gbm");
const { FEATURE_NAMES } = require("./features");
const shared = require("./sharedModels");

const I = Object.fromEntries(FEATURE_NAMES.map((name, i) => [name, i]));

// Chosen from train/test error curves: many small trees at a slow learning
// rate. Bigger trees or more of them only fit noise.
const MEDIAN_OPTIONS = {
  loss: "absolute",
  learningRate: 0.03,
  maxIter: 400,
  maxLeafNodes: 8,
  minSamplesLeaf: 20,
  l2: 1,
  maxBins: 64,
};
// Fewer rounds: the Poisson loss's error curve bottomed out at ~150.
const MEAN_OPTIONS = { ...MEDIAN_OPTIONS, loss: "poisson", maxIter: 150 };
// The median booster's share. On real baskets 0.5 had the lowest overall error,
// and moving either way traded ordinary hours against busy ones.
const MEDIAN_SHARE = 0.5;
// The share of the pair taught on other shops. Any share from 0.2 to 0.6 beat
// none in every season but one (eval/research/r9/hourly.py).
const SHARED_SHARE = 0.5;
// Rows used to measure which inputs matter (permutation importance).
const IMPORTANCE_ROWS = 1000;
// "Hit" band the confidence refers to: within ±20% or ±2 units of the forecast,
// the same tolerance as the evaluation's hit rate.
const HIT_ABS = 2;
const HIT_REL = 0.2;

// The boosters' target is units ÷ this hour's normal level, floored so a
// near-empty hour can't blow the multiple up.
const RATIO_FLOOR = 0.25;
const ratioBase = (f) => Math.max(f[I.profileDemand], RATIO_FLOOR);

function loadEnsemble(json) {
  return {
    median: HistGradientBoosting.load(json.median),
    mean: HistGradientBoosting.load(json.mean),
    dispersion: json.dispersion ?? 0,
  };
}

/** Units forecast for each feature row. */
function predictDemand(model, featureRows) {
  if (!featureRows.length) return [];
  const multiples = ({ median, mean }) => {
    const middle = median.predict(featureRows);
    const average = mean.predict(featureRows);
    return middle.map((v, i) => Math.max(0, MEDIAN_SHARE * v + (1 - MEDIAN_SHARE) * average[i]));
  };
  const own = multiples(model);
  const others = multiples(shared.hourly);
  return featureRows.map((f, i) => ((1 - SHARED_SHARE) * own[i] + SHARED_SHARE * others[i]) * ratioBase(f));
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
    const p = predictDemand(model, feats);
    return p.reduce((s, v, i) => s + Math.abs(v - labels[i]), 0) / p.length;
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

/**
 * Trains both boosters. `weights` lets recent rows count more. Returns a
 * plain-JSON model plus feature importances.
 */
function fitEnsemble(X, y, { weights } = {}) {
  const base = X.map(ratioBase);
  const ratio = y.map((v, i) => v / base[i]);
  const ratioWeights = base.map((b, i) => b * (weights ? weights[i] : 1));
  const fit = (options) => new HistGradientBoosting(options).fit(X, ratio, { weights: ratioWeights }).toJSON();
  const json = { median: fit(MEDIAN_OPTIONS), mean: fit(MEAN_OPTIONS) };
  const loaded = loadEnsemble(json);
  json.dispersion = calibrateDispersion(predictDemand(loaded, X), y, weights);
  return { modelJSON: json, featureImportances: permutationImportance(loaded, X, y) };
}

module.exports = {
  fitEnsemble,
  loadEnsemble,
  predictDemand,
  permutationImportance,
  hitProbability,
  confidenceFor,
  calibrateDispersion,
  MEDIAN_OPTIONS,
  MEAN_OPTIONS,
  RATIO_FLOOR,
};
