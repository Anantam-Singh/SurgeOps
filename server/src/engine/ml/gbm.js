/**
 * gbm.js
 * Histogram gradient boosting for regression: the same algorithm family as
 * LightGBM and scikit-learn's HistGradientBoostingRegressor, in plain
 * JavaScript with no dependencies.
 *
 * Each feature is cut into at most `maxBins` quantile bins once. Every boosting
 * round fits one small tree to the gradient of the loss, grown best-leaf-first
 * up to `maxLeafNodes` leaves, and adds it scaled by `learningRate`.
 *
 * Losses:
 *  - "absolute": least absolute deviation. Leaves are the median residual, so
 *    the model forecasts the median, which is what MAE and WAPE (the accuracy
 *    metric) reward. Robust to one-off spikes in the training history.
 *  - "poisson":  log-link Poisson deviance for counts. Accepts an `offset`
 *    (a known baseline per row), so trees only learn the correction to it.
 *  - "squared":  plain least squares.
 *  - "logistic": a yes/no question; predicts the chance of yes. Only for models taught
 *    elsewhere (surge-models.json), so there is no fitting code for it here.
 */

const DEFAULTS = {
  loss: "absolute",
  learningRate: 0.05,
  maxIter: 300,
  maxLeafNodes: 15,
  minSamplesLeaf: 20,
  l2: 1,
  maxBins: 64,
};
const MIN_HESSIAN = 1e-3;
const MIN_GAIN = 1e-7;

function weightedMedian(values, weights) {
  const idx = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (const i of idx) {
    acc += weights[i];
    if (acc >= total / 2) return values[i];
  }
  return values[idx[idx.length - 1]] ?? 0;
}

/** Up to maxBins - 1 split thresholds per feature, between distinct values. */
function binEdges(column, maxBins) {
  const distinct = [...new Set(column)].sort((a, b) => a - b);
  if (distinct.length <= maxBins) {
    return distinct.slice(0, -1).map((v, i) => (v + distinct[i + 1]) / 2);
  }
  const sorted = [...column].sort((a, b) => a - b);
  const edges = [];
  for (let k = 1; k < maxBins; k++) {
    const q = sorted[Math.floor((k * sorted.length) / maxBins)];
    const next = distinct.find((v) => v > q);
    if (next === undefined) break;
    const edge = (q + next) / 2;
    if (!edges.length || edge > edges[edges.length - 1]) edges.push(edge);
  }
  return edges;
}

function binOf(edges, value) {
  let lo = 0, hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (value <= edges[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

class HistGradientBoosting {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.trees = [];
    this.baseline = 0;
    this.gains = [];
  }

  /**
   * @param {number[][]} X rows of features
   * @param {number[]} y targets
   * @param {{weights?: number[], offset?: number[]}} [extra] offset: poisson only, a
   *   known expected value per row that the model multiplies.
   */
  fit(X, y, { weights, offset } = {}) {
    const o = this.options;
    if (o.loss === "logistic") throw new Error("gbm.js can't fit a logistic model.");
    const n = X.length;
    const nFeatures = X[0].length;
    const w = weights || new Array(n).fill(1);
    const logOffset = offset && o.loss === "poisson" ? offset.map((v) => Math.log(Math.max(v, 1e-6))) : null;

    // Bin every feature once.
    this.edges = [];
    const bins = [];
    for (let f = 0; f < nFeatures; f++) {
      const column = X.map((row) => row[f]);
      const edges = binEdges(column, o.maxBins);
      this.edges.push(edges);
      bins.push(Uint8Array.from(column, (v) => binOf(edges, v)));
    }
    this.gains = new Array(nFeatures).fill(0);

    // Starting point: the best constant for the loss.
    if (o.loss === "absolute") this.baseline = weightedMedian(y, w);
    else if (o.loss === "poisson") {
      let sy = 0, se = 0;
      for (let i = 0; i < n; i++) {
        sy += w[i] * y[i];
        se += w[i] * (logOffset ? Math.exp(logOffset[i]) : 1);
      }
      this.baseline = Math.log(Math.max(sy, 1e-6) / Math.max(se, 1e-6));
    } else this.baseline = y.reduce((a, v, i) => a + v * w[i], 0) / w.reduce((a, b) => a + b, 0);

    const raw = new Float64Array(n).fill(this.baseline);
    if (logOffset) for (let i = 0; i < n; i++) raw[i] += logOffset[i];
    const g = new Float64Array(n);
    const h = new Float64Array(n);

    this.trees = [];
    for (let it = 0; it < o.maxIter; it++) {
      for (let i = 0; i < n; i++) {
        if (o.loss === "absolute") {
          g[i] = w[i] * Math.sign(raw[i] - y[i]);
          h[i] = w[i];
        } else if (o.loss === "poisson") {
          const mu = Math.exp(raw[i]);
          g[i] = w[i] * (mu - y[i]);
          h[i] = w[i] * mu;
        } else {
          g[i] = w[i] * (raw[i] - y[i]);
          h[i] = w[i];
        }
      }
      const tree = this._growTree(bins, g, h, n, nFeatures);
      if (o.loss === "absolute") {
        // Newton steps on |error| are meaningless: set each leaf to the median
        // residual of its rows instead (Friedman's LAD boosting).
        for (const leaf of tree.leaves) {
          const res = leaf.rows.map((i) => y[i] - raw[i]);
          tree.nodes[leaf.node].value = weightedMedian(res, leaf.rows.map((i) => w[i])) * o.learningRate;
        }
      }
      for (const leaf of tree.leaves) {
        const v = tree.nodes[leaf.node].value;
        for (const i of leaf.rows) raw[i] += v;
      }
      this.trees.push(tree.nodes);
    }
    delete this.edges; // thresholds live in the nodes as real values
    return this;
  }

  _growTree(bins, g, h, n, nFeatures) {
    const o = this.options;
    const nodes = [];
    const histogram = (rows) => {
      const hist = [];
      for (let f = 0; f < nFeatures; f++) {
        const nb = this.edges[f].length + 1;
        const G = new Float64Array(nb), H = new Float64Array(nb), C = new Uint32Array(nb);
        const col = bins[f];
        for (const i of rows) {
          const b = col[i];
          G[b] += g[i]; H[b] += h[i]; C[b]++;
        }
        hist.push({ G, H, C });
      }
      return hist;
    };
    const leafValue = (G, H) => (-G / (H + o.l2)) * o.learningRate;
    const bestSplit = (rows) => {
      const hist = histogram(rows);
      let Gt = 0, Ht = 0;
      for (const i of rows) { Gt += g[i]; Ht += h[i]; }
      const parentScore = (Gt * Gt) / (Ht + o.l2);
      let best = null;
      for (let f = 0; f < nFeatures; f++) {
        const { G, H, C } = hist[f];
        let GL = 0, HL = 0, CL = 0;
        for (let b = 0; b < G.length - 1; b++) {
          GL += G[b]; HL += H[b]; CL += C[b];
          const CR = rows.length - CL;
          if (CL < o.minSamplesLeaf) continue;
          if (CR < o.minSamplesLeaf) break;
          const HR = Ht - HL;
          if (HL < MIN_HESSIAN || HR < MIN_HESSIAN) continue;
          const GR = Gt - GL;
          const gain = (GL * GL) / (HL + o.l2) + (GR * GR) / (HR + o.l2) - parentScore;
          if (gain > MIN_GAIN && (!best || gain > best.gain)) best = { f, b, gain };
        }
      }
      return { best, G: Gt, H: Ht };
    };

    const allRows = Array.from({ length: n }, (_, i) => i);
    const root = bestSplit(allRows);
    nodes.push({ value: leafValue(root.G, root.H) });
    const open = [{ node: 0, rows: allRows, ...root }];
    const leaves = [];
    let leafCount = 1;
    while (open.length) {
      // Best-first: split whichever open leaf gains the most.
      open.sort((a, b) => (b.best?.gain ?? -1) - (a.best?.gain ?? -1));
      const cur = open.shift();
      if (!cur.best || leafCount >= o.maxLeafNodes) {
        leaves.push(cur);
        continue;
      }
      const { f, b, gain } = cur.best;
      const left = [], right = [];
      for (const i of cur.rows) (bins[f][i] <= b ? left : right).push(i);
      this.gains[f] += gain;
      const node = nodes[cur.node];
      node.feature = f;
      node.threshold = this.edges[f][b];
      node.left = nodes.length;
      node.right = nodes.length + 1;
      delete node.value;
      for (const rows of [left, right]) {
        const split = bestSplit(rows);
        nodes.push({ value: leafValue(split.G, split.H) });
        open.push({ node: nodes.length - 1, rows, ...split });
      }
      leafCount++;
    }
    return { nodes, leaves };
  }

  /** Raw score per row (log scale for poisson, before the offset). */
  _raw(row) {
    let s = this.baseline;
    for (const nodes of this.trees) {
      let k = 0;
      while (nodes[k].value === undefined) k = row[nodes[k].feature] <= nodes[k].threshold ? nodes[k].left : nodes[k].right;
      s += nodes[k].value;
    }
    return s;
  }

  /** @param {number[][]} X @param {{offset?: number[]}} [extra] */
  predict(X, { offset } = {}) {
    return X.map((row, i) => {
      const raw = this._raw(row);
      if (this.options.loss === "logistic") return 1 / (1 + Math.exp(-raw));
      if (this.options.loss !== "poisson") return raw;
      return Math.exp(raw) * (offset ? Math.max(offset[i], 1e-6) : 1);
    });
  }

  /** Share of the total split gain each feature earned (sums to 1). */
  featureImportance() {
    const total = this.gains.reduce((a, b) => a + b, 0);
    return this.gains.map((v) => (total > 0 ? v / total : 0));
  }

  toJSON() {
    return { options: this.options, baseline: this.baseline, trees: this.trees, gains: this.gains };
  }

  static load(json) {
    const m = new HistGradientBoosting(json.options);
    m.baseline = json.baseline;
    m.trees = json.trees;
    m.gains = json.gains;
    return m;
  }
}

module.exports = { HistGradientBoosting, weightedMedian, binEdges, binOf };
