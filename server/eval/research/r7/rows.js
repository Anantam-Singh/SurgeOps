/**
 * Round 7: forecasting rows from real baskets (data/grocery-history).
 *   node r7/rows.js <orders.csv.gz> <out.csv>
 * For each of the last 7 days: train on everything before midnight, forecast
 * that day. Rows come from the production pipeline, and the live JavaScript
 * model's own forecasts are written next to them (column `production`).
 */
const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");
const SERVER = path.join(__dirname, "../../..");
const model = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { FEATURE_NAMES } = require(path.join(SERVER, "src/engine/ml/features"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));
const { mulberry32 } = require(path.join(SERVER, "eval/syntheticWorld"));
const products = require(path.join(SERVER, "data/grocery-history/products.json"));

const [IN, OUT] = process.argv.slice(2);
const HOUR = 3600e3;
const FIRST_DAY = new Date(2026, 10, 30); // any Monday
const ORIGINS = [14, 15, 16, 17, 18, 19, 20];
const categoryOf = new Map(products.map((p) => [p.sku, p.category]));
const categories = [...new Set(products.map((p) => p.category))];
const midnight = (day) => new Date(FIRST_DAY.getFullYear(), FIRST_DAY.getMonth(), FIRST_DAY.getDate() + day).getTime();

const orders = gunzipSync(fs.readFileSync(IN)).toString().trimEnd().split("\n").slice(1).map((line, i) => {
  const [day, minute, store, items] = line.split(",");
  return {
    areaId: store,
    placedAt: new Date(midnight(+day) + minute * 60e3 + (i % 60) * 1000),
    items: items.split(" ").map((x) => x.split(":")).map(([sku, qty]) => ({ sku, qty: +qty, category: categoryOf.get(sku) })),
  };
});
const areas = [...new Set(orders.map((o) => o.areaId))].sort().map((code) => ({
  _id: code, city: "Bengaluru", capacity: { maxUnits: 5000, currentUnits: 4000, reorderBufferPct: 15 }, config: {},
}));
const units = new Map();
for (const o of orders) for (const i of o.items) {
  const k = `${o.areaId}|${i.category}|${Math.floor((o.placedAt - midnight(0)) / HOUR)}`;
  units.set(k, (units.get(k) ?? 0) + i.qty);
}
const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

(async () => {
  const lines = [["origin", "split", "area", "category", "t", "label", ...FEATURE_NAMES, "median5d", "lastWeek", "weight", "production"].join(",")];
  for (const day of ORIGINS) {
    const cutoff = midnight(day);
    Math.random = mulberry32(day);
    const past = orders.filter((o) => o.placedAt < cutoff);
    const base = { areas, categories, festivalsByCity: {} };
    const profile = model.modelWeekendProfile({
      ...base, orders: past, now: cutoff,
      weekendFactorsByArea: Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(past.filter((o) => o.areaId === a._id), { referenceTime: new Date(cutoff) })])),
    });
    const train = await model.buildTrainingRows({ ...base, orders: past, now: cutoff, lookbackDays: 13, ...profile });
    const test = (await model.buildTrainingRows({ ...base, orders, now: cutoff + 24 * HOUR, lookbackDays: 2, ...profile })).filter((r) => r.windowEnd > cutoff);
    const fitted = model.fitRows(train, cutoff);
    const forecast = model.forecastWithModel(fitted.model, test.map((r) => r.features), test.map((r) => r.shoppers));
    const weights = model.recencyWeights(train, cutoff);
    const emit = (split) => (r, i) => {
      const h = Math.round((r.windowEnd - midnight(0)) / HOUR) - 1;
      const at = (hoursBack) => units.get(`${r.areaId}|${r.category}|${h - hoursBack}`) ?? 0;
      lines.push([day, split, r.areaId, r.category, +r.windowEnd, r.label, ...r.features.map((v) => +v.toFixed(5)),
        median([1, 2, 3, 4, 5].map((d) => at(d * 24))), at(168), split === "train" ? weights[i].toFixed(5) : 1,
        split === "test" ? forecast[i].predictedDemand : ""].join(","));
    };
    train.forEach(emit("train"));
    test.forEach(emit("test"));
  }
  fs.writeFileSync(OUT, lines.join("\n"));
  console.log(OUT, lines.length - 1, "rows");
})();
