const test = require("node:test");
const assert = require("node:assert/strict");
const { applySurge, quoteCart } = require("../src/surgeRules");

const cola = { sku: "COLA", name: "Cola", category: "beverages", unitPrice: 40, available: 100 };
const milk = { sku: "MILK", name: "Milk", category: "essentials", unitPrice: 30, available: 100 };
const surge = (category, severity, skus = []) => ({ category, severity, topSkus: skus.map((sku) => ({ sku })) });

test("no surge: normal price and limit", () => {
  const p = applySurge(cola, [surge("snacks", "critical")]);
  assert.deepEqual([p.unitPrice, p.maxPerOrder, p.surge], [40, 10, null]);
});

test("a critical surge limits quantity and raises the price", () => {
  const p = applySurge(cola, [surge("beverages", "critical", ["COLA"])]);
  assert.deepEqual([p.unitPrice, p.listPrice, p.maxPerOrder, p.surge.topSeller], [44, 40, 3, true]);
});

test("a warning only limits quantity", () => {
  const p = applySurge(cola, [surge("beverages", "warning")]);
  assert.deepEqual([p.unitPrice, p.maxPerOrder], [40, 6]);
});

test("essentials are limited but never cost more", () => {
  const p = applySurge(milk, [surge("essentials", "critical")]);
  assert.deepEqual([p.unitPrice, p.maxPerOrder, p.surge.priceUpPct], [30, 3, 0]);
});

test("surge pricing can be turned off", () => {
  const p = applySurge(cola, [surge("beverages", "critical")], { surgePricing: false });
  assert.deepEqual([p.unitPrice, p.maxPerOrder], [40, 3]);
});

test("the limit is never above what's on the shelf", () => {
  assert.equal(applySurge({ ...cola, available: 2 }, []).maxPerOrder, 2);
});

test("quote: an unchanged cart", () => {
  const quote = quoteCart([{ sku: "COLA", qty: 2 }, { sku: "MILK", qty: 1 }], [cola, milk].map((p) => applySurge(p, [])));
  assert.equal(quote.total, 110);
  assert.deepEqual(quote.changes, []);
});

test("quote: a surge lowers the quantity and says why", () => {
  const quote = quoteCart([{ sku: "COLA", qty: 5 }], [applySurge(cola, [surge("beverages", "critical")])]);
  assert.equal(quote.total, 132);
  assert.match(quote.changes[0].message, /limited to 3 per order while demand is high/);
});

test("quote: splitting an item over two lines doesn't dodge the limit", () => {
  const quote = quoteCart([{ sku: "COLA", qty: 3 }, { sku: "COLA", qty: 3 }], [applySurge(cola, [surge("beverages", "critical")])]);
  assert.equal(quote.lines[0].qty, 3);
});

test("quote: sold-out items are removed", () => {
  const quote = quoteCart([{ sku: "COLA", qty: 1 }], [applySurge({ ...cola, available: 0 }, [])]);
  assert.deepEqual([quote.lines.length, quote.total, quote.changes[0].qty], [0, 0, 0]);
});
