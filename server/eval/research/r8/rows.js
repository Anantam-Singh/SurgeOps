/**
 * Round 8, step 2: production features for a whole year.
 *   node r8/rows.js <orders.csv.gz> <out.csv> <first week> <last week>
 * Every week from the third: train on the 14 days before its Monday, test on
 * its 7 days. Uses the real 2017 dates.
 */
const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");
const SERVER = path.join(__dirname, "../../..");
const model = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { FEATURE_NAMES } = require(path.join(SERVER, "src/engine/ml/features"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));
const products = require(path.join(SERVER, "data/grocery-history/products.json"));

const [IN, OUT, FROM, TO] = process.argv.slice(2);
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const midnight = (day) => new Date(2017, 0, 2 + day).getTime();
const categoryOf = new Map(products.map((p) => [p.sku, p.category]));
const categories = [...new Set(products.map((p) => p.category))];
const orders = gunzipSync(fs.readFileSync(IN)).toString().trimEnd().split("\n").slice(1).map((line, i) => {
  const [day, minute, store, items] = line.split(",");
  return {
    areaId: store,
    placedAt: new Date(midnight(+day) + minute * 60e3 + (i % 60) * 1000),
    items: items.split(" ").map((x) => x.split(":")).map(([sku, qty]) => ({ sku, qty: +qty, category: categoryOf.get(sku) })),
  };
});
const areas = [...new Set(orders.map((o) => o.areaId))].sort().map((code) => ({ _id: code, city: "x", capacity: { maxUnits: 5000, currentUnits: 4000 }, config: {} }));

(async () => {
  const lines = [["origin", "split", "area", "category", "hour", "label", ...FEATURE_NAMES, "weight"].join(",")];
  for (let week = +FROM; week <= +TO; week++) {
    const cutoff = midnight(week * 7);
    const near = orders.filter((o) => o.placedAt >= cutoff - 36 * DAY && o.placedAt < cutoff + 7 * DAY);
    const past = near.filter((o) => o.placedAt < cutoff);
    const base = { areas, categories, festivalsByCity: {} };
    const profile = model.modelWeekendProfile({
      ...base, orders: past, now: cutoff,
      weekendFactorsByArea: Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(past.filter((o) => o.areaId === a._id), { referenceTime: new Date(cutoff) })])),
    });
    const train = await model.buildTrainingRows({ ...base, orders: past, now: cutoff, lookbackDays: 14, ...profile });
    const test = (await model.buildTrainingRows({ ...base, orders: near, now: cutoff + 7 * DAY, lookbackDays: 8, ...profile })).filter((r) => r.windowEnd > cutoff);
    const weights = model.recencyWeights(train, cutoff);
    const emit = (split) => (r, i) => lines.push([week, split, r.areaId, r.category, Math.round((r.windowEnd - midnight(0)) / HOUR) - 1, r.label,
      ...r.features.map((v) => +v.toFixed(4)), split === "train" ? weights[i].toFixed(4) : 1].join(","));
    train.forEach(emit("train"));
    test.forEach(emit("test"));
  }
  fs.writeFileSync(OUT, lines.join("\n"));
  console.log(OUT, lines.length - 1);
})();
