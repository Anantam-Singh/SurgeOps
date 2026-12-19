// Same current MongoDB orders (read-only), same 70/30 per-store split: v4 replica vs v5.
const path = require("path");
const S = process.argv[2];
const { mulberry32 } = require(path.join(S, "eval/syntheticWorld"));
(async () => {
  require("dns").setServers(["8.8.8.8", "8.8.4.4"]);
  require(path.join(S, "node_modules/dotenv")).config({ path: path.join(S, ".env"), quiet: true });
  const mongoose = require(path.join(S, "node_modules/mongoose"));
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const d = mongoose.connection.db;
  const [areas, orders, products, festivals] = await Promise.all([
    d.collection("areas").find({}).toArray(),
    d.collection("orders").find({}, { projection: { areaId: 1, items: 1, placedAt: 1, metadata: 1 } }).toArray(),
    d.collection("products").find({}, { projection: { category: 1 } }).toArray(),
    d.collection("festivals").find({}).toArray(),
  ]);
  await mongoose.disconnect();
  for (const o of orders) o.placedAt = new Date(o.placedAt);
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  const data = { areas, orders, categories, festivalsByCity };
  const out = {};
  for (const [name, file] of [["v4", path.join(__dirname, "forecastEval_v4.js")], ["v5", path.join(S, "eval/forecastEval.js")]]) {
    Math.random = mulberry32(49);
    const r = await require(file).evaluateForecastHoldout(data);
    out[name] = r;
    const w = r.withoutSpikes;
    console.log(name, "all hours: MAE", r.model.mae.toFixed(3), "acc", (r.model.forecastAccuracy * 100).toFixed(1), "hit", (r.model.withinTolerance * 100).toFixed(1), "r2", r.model.r2.toFixed(3),
      "| without bursts: MAE", w.model.mae.toFixed(3), "acc", (w.model.forecastAccuracy * 100).toFixed(1), "r2", w.model.r2.toFixed(3),
      "| conf", (r.confidence.overall?.meanConfidence ?? NaN).toFixed(3), "hit", (r.confidence.overall?.hitRate ?? NaN).toFixed(3), "| rows", r.setup.trainRows, "/", r.setup.testRows);
  }
  require("fs").writeFileSync(path.join(__dirname, "results", "compare-db.json"), JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
