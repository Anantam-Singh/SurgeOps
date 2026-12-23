const test = require("node:test");
const assert = require("node:assert/strict");
const { PRODUCTS, HISTORY_DAYS, loadHistory } = require("../data/grocery-history");

const NOW = new Date(2026, 11, 23, 18, 30); // a Wednesday
const orders = loadHistory(NOW);

test("the history covers every day up to now, and nothing after it", () => {
  assert.equal(new Set(orders.map((o) => o.placedAt.toDateString())).size, HISTORY_DAYS);
  assert.ok(orders.every((o) => o.placedAt < NOW));
  assert.ok(orders.some((o) => NOW - o.placedAt < 60 * 60 * 1000));
});

test("every item is a known product with a whole quantity", () => {
  const skus = new Set(PRODUCTS.map((p) => p.sku));
  for (const { items } of orders) for (const { sku, qty } of items) assert.ok(skus.has(sku) && Number.isInteger(qty) && qty > 0);
});

test("evenings are busier than nights, and weekdays stay weekdays", () => {
  const at = (hour) => orders.filter((o) => o.placedAt.getHours() === hour).length;
  assert.ok(at(17) > 10 * at(4));
  // The same source day always lands on the same weekday, whatever today is.
  const saturdays = (now) => loadHistory(now).filter((o) => o.placedAt.getDay() === 6).length;
  assert.equal(saturdays(NOW), saturdays(new Date(2026, 11, 25, 18, 30)));
});
