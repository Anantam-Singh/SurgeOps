const test = require("node:test");
const assert = require("node:assert/strict");

const {
  calculateCurrentDemand,
  calculateBaselineDemand,
  calculateSurgePercentage,
} = require("../src/engine/velocity");

// Fixed reference so "current window" and "N days ago" windows are deterministic.
const REF = new Date("2026-01-10T12:00:00.000Z");

function order(minutesAgo, items, ref = REF) {
  return { placedAt: new Date(ref.getTime() - minutesAgo * 60 * 1000), items };
}

test("calculateCurrentDemand sums qty for the matching category within the window", () => {
  const orders = [
    order(10, [{ category: "beverages", sku: "b1", qty: 3 }]),
    order(30, [{ category: "beverages", sku: "b2", qty: 2 }]),
    order(70, [{ category: "beverages", sku: "b1", qty: 5 }]), // outside 60m window
    order(5, [{ category: "snacks", sku: "s1", qty: 9 }]), // wrong category
  ];
  const demand = calculateCurrentDemand({
    orders,
    category: "beverages",
    windowMinutes: 60,
    referenceTime: REF,
  });
  assert.equal(demand, 5);
});

test("calculateCurrentDemand can narrow to a single sku", () => {
  const orders = [
    order(10, [{ category: "beverages", sku: "b1", qty: 3 }]),
    order(20, [{ category: "beverages", sku: "b2", qty: 4 }]),
  ];
  const demand = calculateCurrentDemand({
    orders,
    category: "beverages",
    sku: "b1",
    windowMinutes: 60,
    referenceTime: REF,
  });
  assert.equal(demand, 3);
});

test("calculateBaselineDemand takes the median across lookback days", () => {
  // Same window one, two and three days ago carrying 2, 10 and 6 units.
  const dayMs = 24 * 60;
  const orders = [
    order(dayMs + 10, [{ category: "beverages", sku: "b1", qty: 2 }]),
    order(2 * dayMs + 10, [{ category: "beverages", sku: "b1", qty: 10 }]),
    order(3 * dayMs + 10, [{ category: "beverages", sku: "b1", qty: 6 }]),
  ];
  const { baseline, sampleSize, samples } = calculateBaselineDemand({
    orders,
    category: "beverages",
    windowMinutes: 60,
    referenceTime: REF,
    lookbackDays: 5,
  });
  assert.equal(sampleSize, 5);
  assert.deepEqual(samples, [2, 10, 6, 0, 0]);
  assert.equal(baseline, 2); // median of [0,0,2,6,10]
});

test("calculateBaselineDemand yields a zero baseline when there is no history", () => {
  // Every lookback day contributes a 0 sample, so the median is 0 (not null).
  // The detector separately treats a 0 baseline as INSUFFICIENT_BASELINE.
  const { baseline, sampleSize, samples } = calculateBaselineDemand({
    orders: [],
    category: "beverages",
    windowMinutes: 60,
    referenceTime: REF,
  });
  assert.equal(baseline, 0);
  assert.equal(sampleSize, 5);
  assert.deepEqual(samples, [0, 0, 0, 0, 0]);
});

test("calculateSurgePercentage computes percent increase over baseline", () => {
  assert.equal(calculateSurgePercentage(15, 10), 50);
  assert.equal(calculateSurgePercentage(10, 10), 0);
});

test("calculateSurgePercentage guards against a zero/null baseline", () => {
  assert.equal(calculateSurgePercentage(5, 0), null);
  assert.equal(calculateSurgePercentage(5, null), null);
});
