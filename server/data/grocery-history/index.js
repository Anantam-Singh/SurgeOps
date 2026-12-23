/**
 * Real supermarket baskets, laid out as three weeks of orders for the demo
 * stores. See README.md in this folder for the source and what was changed.
 */
const { readFileSync } = require("fs");
const { gunzipSync } = require("zlib");
const path = require("path");

const PRODUCTS = require("./products.json").map(({ source, ...product }) => product);
const WEEKS = 3;
const HISTORY_DAYS = WEEKS * 7;

const mondayFirst = (date) => (date.getDay() + 6) % 7;

function readRows() {
  const [, ...lines] = gunzipSync(readFileSync(path.join(__dirname, "orders.csv.gz"))).toString("utf8").trimEnd().split("\n");
  return lines.map((line) => {
    const [day, minute, store, items] = line.split(",");
    return {
      day: Number(day),
      minute: Number(minute),
      store,
      items: items.split(" ").map((item) => {
        const [sku, qty] = item.split(":");
        return { sku, qty: Number(qty) };
      }),
    };
  });
}

/**
 * Orders for the `HISTORY_DAYS` days ending at `now`. A Saturday 6 pm basket
 * lands on a Saturday at 6 pm local time, and today stops at `now`.
 * @returns {{ store: string, placedAt: Date, items: { sku: string, qty: number }[] }[]}
 */
function loadHistory(now = new Date()) {
  const byDay = new Map();
  for (const row of readRows()) {
    if (!byDay.has(row.day)) byDay.set(row.day, []);
    byDay.get(row.day).push(row);
  }

  const orders = [];
  for (let daysAgo = HISTORY_DAYS - 1; daysAgo >= 0; daysAgo--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
    const week = WEEKS - 1 - Math.floor(daysAgo / 7);
    for (const [i, row] of (byDay.get(week * 7 + mondayFirst(date)) ?? []).entries()) {
      const placedAt = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, row.minute, i % 60);
      if (placedAt < now) orders.push({ store: row.store, placedAt, items: row.items });
    }
  }
  return orders;
}

module.exports = { PRODUCTS, HISTORY_DAYS, loadHistory };
