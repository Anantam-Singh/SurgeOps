// Which calm-hour blend the live JavaScript picks on your orders' hold-out, and each blend's error on the
// held-out 48 hours. Reads dv/DB/db.csv (r4/dbrows.js). usage: node r5/db_blend_js.js [serverDir]
const path = require("path"), fs = require("fs");
const S = path.resolve(process.argv[2] || path.join(__dirname, "../../.."));
const e = require(path.join(S, "src/engine/ml/demandEnsemble"));
const { FEATURE_NAMES } = require(path.join(S, "src/engine/ml/features"));
const { HistGradientBoosting } = require(path.join(S, "src/engine/ml/gbm"));
const { PoissonGLM } = require(path.join(S, "src/engine/ml/poissonGlm"));
const lines = fs.readFileSync(path.join(__dirname, "..", "dv", "DB", "db.csv"), "utf8").trim().split("\n");
const h = lines[0].split(","), col = (n) => h.indexOf(n);
const rows = lines.slice(1).map((l) => l.split(",")).filter((r) => r[col("split")] === "train");
const X = rows.map((r) => FEATURE_NAMES.map((n) => +r[col(n)])), y = rows.map((r) => +r[col("label")]), t = rows.map((r) => +r[col("t")]);
const DAY = 864e5, HOUR = 36e5, iP = FEATURE_NAMES.indexOf("profileDemand"), iR = FEATURE_NAMES.indexOf("recentVsProfile");
const end = Math.max(...t);
const chosen = e.chooseCalmBlend(X, y, { weights: t.map((x) => 0.5 ** ((end - x) / (5 * DAY))), times: t });
// Re-score a few blends on the same held-out hours.
const cut = end - e.VALIDATION_HOURS * HOUR, fit = [], val = [];
t.forEach((x, i) => (x <= cut ? fit : val).push(i));
const fmax = Math.max(...fit.map((i) => t[i])), w = fit.map((i) => 0.5 ** ((fmax - t[i]) / (5 * DAY)));
const base = (f) => Math.max(f[iP], e.RATIO_FLOOR), Xf = fit.map((i) => X[i]);
const g = new HistGradientBoosting(e.GBM_OPTIONS).fit(Xf, fit.map((i) => y[i] / base(X[i])), { weights: fit.map((i, k) => w[k] * base(X[i])) });
const l = new PoissonGLM(e.GLM_OPTIONS).fit(Xf.map(e.glmRow), fit.map((i) => y[i]), { weights: w });
const calm = val.filter((i) => X[i][iR] < e.SURGE_SWITCH), R = calm.map((i) => X[i]);
const med = g.predict(R).map((v, k) => v * base(R[k])), lin = l.predict(R.map(e.glmRow));
const err = (a, c) => calm.reduce((s, i, k) => s + Math.abs(Math.round(a * med[k] + (1 - a - c) * lin[k] + c * R[k][iP]) - y[i]), 0);
const blends = { "50/50": err(0.5, 0), chosen: err(chosen.gbm, chosen.profile), "normal level only": err(0, 1) };
const out = { chosen, heldOutErrors: blends, heldOutUnits: calm.reduce((s, i) => s + y[i], 0) };
console.log(JSON.stringify(out));
fs.writeFileSync(path.join(__dirname, "..", "results", "v9", "db_blend_js.json"), JSON.stringify(out, null, 1));
