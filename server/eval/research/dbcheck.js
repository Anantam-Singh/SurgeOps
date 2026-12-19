// Scores the production forecast eval (DB hold-out) on the snapshot, clock frozen at snapshot time.
const path = require("path");
const S = process.argv[2], label = process.argv[3];
const snap = JSON.parse(require("fs").readFileSync(path.join(__dirname, "dbsnap.json"), "utf8"));
const realNow = Date.now; Date.now = () => snap.takenAt;
const { mulberry32 } = require(path.join(S, "eval/syntheticWorld"));
(async () => {
  const { areas, orders, products, festivals } = snap;
  for (const o of orders) o.placedAt = new Date(o.placedAt);
  for (const f of festivals) { f.startDate = new Date(f.startDate); f.endDate = new Date(f.endDate); }
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  Math.random = mulberry32(49);
  const r = await require(path.join(S, "eval/forecastEval.js")).evaluateForecastHoldout({ areas, orders, categories, festivalsByCity });
  const w = r.withoutSpikes;
  console.log(label.padEnd(16), "all: MAE", r.model.mae.toFixed(3), "acc", (r.model.forecastAccuracy * 100).toFixed(2), "hit", (r.model.withinTolerance * 100).toFixed(1), "r2", r.model.r2.toFixed(3),
    "| no bursts: MAE", w.model.mae.toFixed(3), "acc", (w.model.forecastAccuracy * 100).toFixed(2), "r2", w.model.r2.toFixed(3),
    "| conf", (r.confidence.overall?.meanConfidence ?? NaN).toFixed(3), "hit", (r.confidence.overall?.hitRate ?? NaN).toFixed(3), "| rows", r.setup.trainRows, "/", r.setup.testRows);
  require("fs").writeFileSync(path.join(__dirname, "results", "v6", `db_${label}.json`), JSON.stringify(r, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
