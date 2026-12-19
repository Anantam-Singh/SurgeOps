/**
 * metrics.js
 * Pure metric functions for the evaluation harness. No dependencies, no I/O,
 * so every formula here is unit-tested in tests/evalMetrics.test.js.
 */

const safeDiv = (a, b) => (b === 0 ? 0 : a / b);
const round = (x, d = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

// ---------------------------------------------------------------------------
// Classification (surge / no surge)
// ---------------------------------------------------------------------------

/** @param {{truth: boolean, predicted: boolean}[]} samples */
function confusion(samples) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const { truth, predicted } of samples) {
    if (truth && predicted) tp++;
    else if (!truth && predicted) fp++;
    else if (!truth && !predicted) tn++;
    else fn++;
  }
  return { tp, fp, tn, fn };
}

function classificationMetrics(samples) {
  const { tp, fp, tn, fn } = confusion(samples);
  const n = tp + fp + tn + fn;
  const precision = safeDiv(tp, tp + fp);
  const recall = safeDiv(tp, tp + fn);
  const specificity = safeDiv(tn, tn + fp);
  const f1 = safeDiv(2 * precision * recall, precision + recall);
  const mccDen = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  return {
    n,
    positives: tp + fn,
    tp, fp, tn, fn,
    accuracy: safeDiv(tp + tn, n),
    precision,
    recall,
    f1,
    specificity,
    falsePositiveRate: safeDiv(fp, fp + tn),
    balancedAccuracy: (recall + specificity) / 2,
    // Matthews correlation: robust single score for imbalanced classes (-1..1).
    mcc: mccDen === 0 ? 0 : (tp * tn - fp * fn) / mccDen,
  };
}

/**
 * ROC-AUC via the Mann–Whitney U statistic (ties count half).
 * @param {{truth: boolean, score: number}[]} samples — higher score = more surge-like
 */
function rocAuc(samples) {
  const sorted = [...samples].sort((a, b) => a.score - b.score);
  let rankSumPos = 0, nPos = 0, nNeg = 0;
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].score === sorted[i].score) j++;
    const avgRank = (i + j) / 2 + 1; // 1-based average rank of the tie group
    for (let k = i; k <= j; k++) {
      if (sorted[k].truth) { rankSumPos += avgRank; nPos++; } else nNeg++;
    }
    i = j + 1;
  }
  if (nPos === 0 || nNeg === 0) return null;
  return (rankSumPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

/** Average precision (area under the precision–recall curve, step-wise). */
function averagePrecision(samples) {
  const sorted = [...samples].sort((a, b) => b.score - a.score);
  const totalPos = sorted.filter((s) => s.truth).length;
  if (totalPos === 0) return null;
  let tp = 0, fp = 0, ap = 0, i = 0;
  while (i < sorted.length) {
    // Treat tied scores as one threshold step.
    let j = i, groupTp = 0;
    while (j < sorted.length && sorted[j].score === sorted[i].score) {
      if (sorted[j].truth) groupTp++; else fp++;
      j++;
    }
    tp += groupTp;
    if (groupTp > 0) ap += (groupTp / totalPos) * (tp / (tp + fp));
    i = j;
  }
  return ap;
}

// ---------------------------------------------------------------------------
// Regression (demand forecast)
// ---------------------------------------------------------------------------

/**
 * @param {number[]} actual
 * @param {number[]} predicted
 * @param {{absTol?: number, relTol?: number}} [tol] — "within tolerance" means
 *   |error| <= max(absTol, relTol * actual): a hit-rate style accuracy that
 *   stays meaningful for small counts.
 */
function regressionMetrics(actual, predicted, { absTol = 2, relTol = 0.2 } = {}) {
  const n = actual.length;
  if (n === 0) return null;
  let sumAbs = 0, sumSq = 0, sumErr = 0, sumActual = 0, smape = 0, smapeN = 0, mape = 0, mapeN = 0, within = 0;
  for (let i = 0; i < n; i++) {
    const a = actual[i], p = predicted[i], e = p - a;
    sumAbs += Math.abs(e);
    sumSq += e * e;
    sumErr += e;
    sumActual += a;
    if (a + p > 0) { smape += (2 * Math.abs(e)) / (Math.abs(a) + Math.abs(p)); smapeN++; }
    if (a > 0) { mape += Math.abs(e) / a; mapeN++; }
    if (Math.abs(e) <= Math.max(absTol, relTol * a)) within++;
  }
  const mean = sumActual / n;
  let ssTot = 0;
  for (const a of actual) ssTot += (a - mean) ** 2;
  return {
    n,
    meanActual: mean,
    mae: sumAbs / n,
    rmse: Math.sqrt(sumSq / n),
    bias: sumErr / n, // + = over-forecast, - = under-forecast
    // WAPE (= sum|error| / sum actual): the standard demand-planning error;
    // unlike MAPE it doesn't explode on hours with 0-1 units.
    wape: safeDiv(sumAbs, sumActual),
    forecastAccuracy: Math.max(0, 1 - safeDiv(sumAbs, sumActual)),
    mape: mapeN ? mape / mapeN : null,
    smape: smapeN ? smape / smapeN : null,
    r2: ssTot === 0 ? null : 1 - sumSq / ssTot,
    withinTolerance: within / n,
  };
}

/** Skill score vs a reference forecast: 1 = perfect, 0 = no better, <0 = worse. */
const skillScore = (modelMae, referenceMae) => (referenceMae === 0 ? null : 1 - modelMae / referenceMae);

// Spearman rank correlation (used to check whether model confidence tracks error).
function spearman(xs, ys) {
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(v.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys), n = xs.length;
  if (n < 3) return null;
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return dx === 0 || dy === 0 ? null : num / Math.sqrt(dx * dy);
}

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

module.exports = {
  round,
  confusion,
  classificationMetrics,
  rocAuc,
  averagePrecision,
  regressionMetrics,
  skillScore,
  spearman,
  median,
};
