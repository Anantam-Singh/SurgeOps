// Round 6: the production forecast hold-out (evaluateForecastHoldout) on the read-only snapshot, either as before
// (all stores, clock at snapshot time) or "aligned": only the stores with orders in the snapshot's last 2 hours
// (the demo stores), clock on the demo generator's own hour boundary, so every model hour is one generator hour.
// usage: node r6/dbcheck2.js <serverDir> <label> [aligned]   -> results/v10/db_<label>.json
const path = require("path"), fs = require("fs");
const S = path.resolve(process.argv[2]), label = process.argv[3], aligned = process.argv[4] === "aligned";
const GENERATOR_NOW = 1796852712850; // r6/demo_oracle.py: the boundary that makes the generator's hours sharpest
const snap = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "dbsnap.json"), "utf8"));
const HOUR = 3600e3;
for (const o of snap.orders) o.placedAt = new Date(o.placedAt);
let { areas, orders } = snap;
if (aligned) {
  const lastBy = {};
  for (const o of orders) lastBy[o.areaId] = Math.max(lastBy[o.areaId] || 0, o.placedAt.getTime());
  const latest = Math.max(...Object.values(lastBy));
  const keep = new Set(Object.keys(lastBy).filter((id) => latest - lastBy[id] < 2 * HOUR));
  areas = areas.filter((a) => keep.has(a._id.toString()));
  orders = orders.filter((o) => keep.has(o.areaId.toString()) && o.placedAt.getTime() < GENERATOR_NOW);
  Date.now = () => GENERATOR_NOW;
} else Date.now = () => snap.takenAt;
const { mulberry32 } = require(path.join(S, "eval/syntheticWorld"));
(async () => {
  const { products, festivals } = snap;
  for (const f of festivals) { f.startDate = new Date(f.startDate); f.endDate = new Date(f.endDate); }
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  Math.random = mulberry32(49);
  const r = await require(path.join(S, "eval/forecastEval.js")).evaluateForecastHoldout({ areas, orders, categories, festivalsByCity });
  const m = r.model;
  console.log(label.padEnd(18), `MAE ${m.mae.toFixed(3)} acc ${(m.forecastAccuracy * 100).toFixed(2)} hit ${(m.withinTolerance * 100).toFixed(1)} r2 ${m.r2.toFixed(3)}`,
    `| conf ${(r.confidence.overall?.meanConfidence ?? NaN).toFixed(3)} hit ${(r.confidence.overall?.hitRate ?? NaN).toFixed(3)} | rows ${r.setup.trainRows} / ${r.setup.testRows}`);
  fs.mkdirSync(path.join(__dirname, "..", "results", "v10"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "results", "v10", `db_${label}.json`), JSON.stringify(r, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
