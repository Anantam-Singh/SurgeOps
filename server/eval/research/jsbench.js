// Runs a JS model over the same CSV folds as the Python bench, to check the JS
// implementation matches scikit-learn's accuracy.
// usage: node jsbench.js <serverDir> <optionsJSON> [datasets=s1,s2,s3,s4,s5] [lookback=5]
const fs = require("fs");
const path = require("path");
const [SERVER, optsArg, dsArg = "s1,s2,s3,s4,s5", lbArg = "5"] = process.argv.slice(2);
const { HistGradientBoosting } = require(path.join(SERVER, "src/engine/ml/gbm"));
const { PoissonGLM } = require(path.join(SERVER, "src/engine/ml/poissonGlm"));
// Same log-linear design as models.py glm_design (the Python bench).
const glmRow = (r) => {
  const cat = r.categoryIndex;
  return [Math.log(r.profileDemand + 0.5), Math.log(r.recentVsProfile), Math.log1p(r.recentVelocity), Math.log1p(r.sameHourMedian),
    Math.log(r.festivalMultiplier), Math.log(r.weatherMultiplier), r.isWeekend,
    Math.sin((2 * Math.PI * r.hourOfDay) / 24), Math.cos((2 * Math.PI * r.hourOfDay) / 24), cat === 0 ? 1 : 0, cat === 1 ? 1 : 0, cat === 2 ? 1 : 0];
};
const FEATS = ["hourOfDay", "dayOfWeek", "isWeekend", "categoryIndex", "areaUtilizationPct", "weatherMultiplier",
  "festivalMultiplier", "recentVelocity", "sameHourMedian", "expectedDemand", "profileDemand", "recentVsProfile"];
const HOUR = 3600e3;
const opts = JSON.parse(optsArg);
const offsetMode = opts.offset;
delete opts.offset;

function load(name) {
  const [head, ...lines] = fs.readFileSync(path.join(__dirname, "data", `${name}.csv`), "utf8").trim().split("\n");
  const cols = head.split(",");
  return lines.map((l) => {
    const v = l.split(",");
    const r = {};
    cols.forEach((c, i) => (r[c] = c === "split" || c === "area" || c === "category" ? v[i] : Number(v[i])));
    return r;
  });
}

let abs = 0, n = 0, sumY = 0, secs = 0, fits = 0;
for (const ds of dsArg.split(",")) {
  const rows = load(ds);
  for (const origin of [...new Set(rows.map((r) => r.origin))]) {
    let tr = rows.filter((r) => r.origin === origin && r.split === "train");
    const te = rows.filter((r) => r.origin === origin && r.split === "test");
    const cutoff = Math.max(...tr.map((r) => r.t));
    tr = tr.filter((r) => r.t > cutoff - Number(lbArg) * 24 * HOUR);
    if (opts.model === "glm") {
      const t0 = Date.now();
      const g = new PoissonGLM({ alpha: opts.alpha ?? 1e-4 }).fit(tr.map(glmRow), tr.map((r) => r.label));
      secs += (Date.now() - t0) / 1000; fits++;
      const p = g.predict(te.map(glmRow));
      te.forEach((r, i) => { abs += Math.abs(Math.max(0, Math.round(p[i])) - r.label); n++; sumY += r.label; });
      continue;
    }
    const X = tr.map((r) => FEATS.map((f) => r[f]));
    const m = new HistGradientBoosting(opts);
    const t0 = Date.now();
    const prof = (rs) => rs.map((r) => Math.max(r.profileDemand, 0.05));
    m.fit(X, tr.map((r) => r.label), offsetMode ? { offset: prof(tr) } : {});
    secs += (Date.now() - t0) / 1000; fits++;
    const p = m.predict(te.map((r) => FEATS.map((f) => r[f])), offsetMode ? { offset: prof(te) } : {});
    te.forEach((r, i) => { abs += Math.abs(Math.max(0, Math.round(p[i])) - r.label); n++; sumY += r.label; });
  }
}
console.log(JSON.stringify({ opts, mae: +(abs / n).toFixed(4), acc: +(1 - abs / sumY).toFixed(4), fitSec: +(secs / fits).toFixed(3) }));
