const test = require("node:test");
const assert = require("node:assert/strict");
const { allocate } = require("../src/transfers");
const { split } = require("../src/seed");

const row = (sku, from, to, capacity = 100) => ({ sku, from: { onHand: from, capacity }, to: { onHand: to, capacity } });
const total = (lines) => lines.reduce((s, l) => s + l.qty, 0);

test("fills the emptiest shelf first", () => {
  assert.deepEqual(allocate([row("A", 100, 0), row("B", 100, 50)], 30, 15), [{ sku: "A", qty: 30 }]);
});

test("evens shelves out once they reach the same level", () => {
  assert.deepEqual(allocate([row("A", 100, 0), row("B", 100, 10)], 30, 15), [{ sku: "A", qty: 20 }, { sku: "B", qty: 10 }]);
});

test("keeps the sending store at its reorder level", () => {
  assert.equal(total(allocate([row("A", 40, 0)], 100, 15)), 25);
  assert.deepEqual(allocate([row("A", 15, 0)], 100, 15), []);
});

test("never overfills the receiving shelf", () => {
  assert.equal(total(allocate([row("A", 100, 95)], 50, 15)), 5);
});

test("seed split adds up exactly", () => {
  for (const n of [90, 110, 120, 1320]) assert.equal(split(n, 8).reduce((a, b) => a + b, 0), n);
});
