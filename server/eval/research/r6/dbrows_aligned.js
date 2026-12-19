// Round 6: like r4/dbrows.js, but only the stores with orders in the snapshot's last 2 hours (the demo stores), with the clock
// set to the demo generator's own hour boundary, so every model hour is one generator hour (r6/demo_oracle.py).
// usage: node r6/dbrows_aligned.js <serverDir> <outFile> <nowMs>
const path = require("path"), fs = require("fs");
const S = path.resolve(process.argv[2] || path.join(__dirname, "../../.."));
const OUT = process.argv[3];
const NOW = Number(process.argv[4]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const snap = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "dbsnap.json"), "utf8"));
Date.now = () => NOW;
const { mulberry32 } = require(path.join(S, "eval/syntheticWorld"));
const model = require(path.join(S, "src/engine/ml/demandForecastModel"));
const { computeWeekendFactors } = require(path.join(S, "src/engine/velocity"));
const { FEATURE_NAMES } = require(path.join(S, "src/engine/ml/features"));
const HOUR = 3600e3;
(async () => {
  const { products, festivals } = snap;
  for (const o of snap.orders) o.placedAt = new Date(o.placedAt);
  const lastBy = {};
  for (const o of snap.orders) lastBy[o.areaId] = Math.max(lastBy[o.areaId] || 0, o.placedAt.getTime());
  const latest = Math.max(...Object.values(lastBy));
  const keep = new Set(Object.keys(lastBy).filter((id) => latest - lastBy[id] < 2 * HOUR));
  const areas = snap.areas.filter((a) => keep.has(a._id.toString()));
  const orders = snap.orders.filter((o) => keep.has(o.areaId.toString()) && o.placedAt.getTime() < NOW);
  for (const f of festivals) { f.startDate = new Date(f.startDate); f.endDate = new Date(f.endDate); }
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  Math.random = mulberry32(49);
  const now = Date.now();
  const oldest = orders.reduce((m, o) => Math.min(m, o.placedAt.getTime()), now);
  const lookbackDays = Math.ceil((now - oldest) / (24 * HOUR)) + 1;
  const plainRows = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays });
  const cutoffs = new Map();
  for (const area of areas) {
    const id = area._id.toString();
    const times = plainRows.filter((r) => r.areaId === id).map((r) => r.windowEnd.getTime());
    if (times.length < 10) continue;
    cutoffs.set(id, Math.min(...times) + 0.7 * (Math.max(...times) - Math.min(...times)));
  }
  const plainFactors = {};
  for (const area of areas) {
    const id = area._id.toString(), c = cutoffs.get(id);
    if (c === undefined) continue;
    plainFactors[id] = computeWeekendFactors(orders.filter((o) => o.areaId.toString() === id && o.placedAt.getTime() < c), { referenceTime: new Date(c) });
  }
  const trainOrders = orders.filter((o) => { const c = cutoffs.get(o.areaId.toString()); return c !== undefined && o.placedAt.getTime() < c; });
  const { weekendFactorsByArea, hourShares } = model.modelWeekendProfile({ areas, orders, categories, festivalsByCity, now, cutoffFor: (id) => cutoffs.get(id),
    weekendFactorsByArea: plainFactors, shareOrders: trainOrders, shareDays: lookbackDays });
  const rows = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays, weekendFactorsByArea, hourShares });
  const names = Object.fromEntries(areas.map((a) => [a._id.toString(), (a.name || "").replace(/,/g, " ")]));
  const lines = [["seed", "origin", "split", "area", "areaName", "category", "t", "label", ...FEATURE_NAMES].join(",")];
  for (const r of rows) {
    const c = cutoffs.get(r.areaId);
    if (c === undefined) continue;
    lines.push(["db", 0, r.windowEnd.getTime() <= c ? "train" : "test", r.areaId, names[r.areaId], r.category, r.windowEnd.getTime(), r.label, ...r.features].join(","));
  }
  fs.writeFileSync(OUT, lines.join("\n"));
  console.error(`${OUT}: ${lines.length - 1} rows`);
})().catch((e) => { console.error(e); process.exit(1); });
