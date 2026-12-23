/**
 * Scores the daily forecast on real baskets. The shared model was taught on
 * spring and summer, so only autumn is a fair test of it.
 *   node r7/daily.js <spring.csv.gz> <summer.csv.gz> <autumn.csv.gz>
 */
const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");
const SERVER = path.join(__dirname, "../../..");
const { recentAccuracy } = require(path.join(SERVER, "src/engine/dailyForecast"));
const products = require(path.join(SERVER, "data/grocery-history/products.json"));
const categoryOf = new Map(products.map((p) => [p.sku, p.category]));
const categories = [...new Set(products.map((p) => p.category))];

const percent = (v) => `${(100 * v).toFixed(1)}%`;
for (const file of process.argv.slice(2)) {
  const lines = gunzipSync(fs.readFileSync(file)).toString().trimEnd().split("\n").slice(1).map((l) => l.split(","));
  const stores = [...new Set(lines.map((l) => l[2]))].sort();
  const history = Array.from({ length: 21 }, () => stores.map(() => categories.map(() => 0)));
  for (const [day, , store, items] of lines) {
    for (const item of items.split(" ")) {
      const [sku, qty] = item.split(":");
      history[day][stores.indexOf(store)][categories.indexOf(categoryOf.get(sku))] += +qty;
    }
  }
  console.log(path.basename(file), "next day", percent(recentAccuracy(history)), " day after (same 7 days, 13+ days of history)", percent(recentAccuracy(history, { ahead: 2, minHistory: 13 })));
}
