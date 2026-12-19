/**
 * poissonGlm.js
 * Poisson regression (a generalised linear model with a log link) fitted by
 * Newton's method, in plain JavaScript.
 *
 * log(expected count) = b0 + b1·x1 + ... : effects multiply, which is how
 * demand behaves (a 1.5x festival on a 1.3x weekend is ~1.95x), and the
 * prediction can never be negative. Inputs are standardised internally;
 * `alpha` is a small ridge penalty that keeps the fit stable when inputs are
 * nearly collinear.
 */

function solve(A, b) {
  // Gaussian elimination with partial pivoting on a small dense system.
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / d;
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / (M[r][r] || 1e-12);
  }
  return x;
}

const MAX_ETA = 30;

class PoissonGLM {
  constructor({ alpha = 1e-4, maxIter = 100, tol = 1e-8 } = {}) {
    this.options = { alpha, maxIter, tol };
  }

  _z(row) {
    return [1, ...row.map((v, j) => (v - this.mean[j]) / this.sd[j])];
  }

  /** @param {{weights?: number[]}} [extra] per-row weights (default 1) */
  fit(X, y, { weights } = {}) {
    const { alpha, maxIter, tol } = this.options;
    const n = X.length;
    const p = X[0].length;
    const w = weights || new Array(n).fill(1);
    const totalW = w.reduce((a, b) => a + b, 0);
    // Weighted mean and spread of each input, used to standardise it.
    this.mean = new Array(p).fill(0);
    this.sd = new Array(p).fill(0);
    X.forEach((row, i) => row.forEach((v, j) => (this.mean[j] += (w[i] * v) / totalW)));
    X.forEach((row, i) => row.forEach((v, j) => (this.sd[j] += (w[i] * (v - this.mean[j]) ** 2) / totalW)));
    this.sd = this.sd.map((v) => Math.sqrt(v) || 1);
    const Z = X.map((row) => this._z(row));
    const k = p + 1;

    const meanY = y.reduce((a, v, i) => a + w[i] * v, 0) / totalW;
    let beta = [Math.log(Math.max(meanY, 1e-6)), ...new Array(p).fill(0)];
    const objective = (b) => {
      let s = 0;
      for (let i = 0; i < n; i++) {
        const eta = Math.min(MAX_ETA, Z[i].reduce((a, z, j) => a + z * b[j], 0));
        s += w[i] * (Math.exp(eta) - y[i] * eta);
      }
      let pen = 0;
      for (let j = 1; j < k; j++) pen += b[j] * b[j];
      return s / totalW + (alpha / 2) * pen;
    };

    let current = objective(beta);
    for (let it = 0; it < maxIter; it++) {
      const grad = new Array(k).fill(0);
      const H = Array.from({ length: k }, () => new Array(k).fill(0));
      for (let i = 0; i < n; i++) {
        const z = Z[i];
        const mu = Math.exp(Math.min(MAX_ETA, z.reduce((a, v, j) => a + v * beta[j], 0)));
        const r = (w[i] * (mu - y[i])) / totalW;
        for (let a = 0; a < k; a++) {
          grad[a] += r * z[a];
          const wa = (w[i] * mu * z[a]) / totalW;
          for (let b = a; b < k; b++) H[a][b] += wa * z[b];
        }
      }
      for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
      for (let j = 1; j < k; j++) {
        grad[j] += alpha * beta[j];
        H[j][j] += alpha;
      }
      const step = solve(H, grad);
      // Halve the Newton step until the objective actually improves.
      let t = 1, next, value;
      do {
        next = beta.map((b, j) => b - t * step[j]);
        value = objective(next);
        t /= 2;
      } while (value > current && t > 1e-6);
      if (value > current) break;
      const moved = Math.max(...step.map((s) => Math.abs(s * t * 2)));
      beta = next;
      current = value;
      if (moved < tol) break;
    }
    this.beta = beta;
    return this;
  }

  predict(X) {
    return X.map((row) => {
      const z = this._z(row);
      return Math.exp(Math.min(MAX_ETA, z.reduce((a, v, j) => a + v * this.beta[j], 0)));
    });
  }

  toJSON() {
    return { options: this.options, mean: this.mean, sd: this.sd, beta: this.beta };
  }

  static load(json) {
    const m = new PoissonGLM(json.options);
    Object.assign(m, { mean: json.mean, sd: json.sd, beta: json.beta });
    return m;
  }
}

module.exports = { PoissonGLM, solve };
