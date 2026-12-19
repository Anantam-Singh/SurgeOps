const test = require("node:test");
const assert = require("node:assert/strict");

const model = require("../src/engine/ml/demandForecastModel");
const { computeWeekendFactors } = require("../src/engine/velocity");

const HOUR = 60 * 60 * 1000;
// Wednesday 11 March 2026, 10:00 local: the last 14 complete days hold two weekends.
const NOW = new Date(2026, 2, 11, 10, 0, 0).getTime();
const FLAT = { snacks: new Array(24).fill(1 / 24) };
const isWeekendHour = (t) => [0, 6].includes(new Date(t).getDay());

// One snacks order per hour, half past: 4 units on weekdays, 6 on weekends
// (a true weekend factor of 1.5), unless `units` says otherwise.
function storeOrders({ from = NOW - 16 * 24 * HOUR, to = NOW, units = () => null } = {}) {
  const orders = [];
  for (let t = from; t < to; t += HOUR) {
    const qty = units(t) ?? (isWeekendHour(t) ? 6 : 4);
    if (qty > 0) orders.push({ areaId: "s1", placedAt: new Date(t + 30 * 60 * 1000), items: [{ category: "snacks", qty }] });
  }
  return orders;
}

const robust = (orders, extra = {}) =>
  model.computeRobustWeekendFactors({ orders, categories: ["snacks"], hourShares: FLAT, now: NOW, ...extra }).snacks;
const plain = (orders) => computeWeekendFactors(orders, { referenceTime: new Date(NOW) }).snacks;

test("weekend factor from clean history matches the plain day-total ratio", () => {
  const orders = storeOrders();
  assert.equal(robust(orders), 1.5);
  assert.equal(plain(orders), 1.5);
});

test("a weekend surge barely moves the weekend factor", () => {
  const saturdayNoon = new Date(2026, 2, 7, 12).getTime();
  const orders = storeOrders({ units: (t) => (t >= saturdayNoon && t < saturdayNoon + 3 * HOUR ? 30 : null) });
  assert.ok(plain(orders) > 1.55, `plain day totals are pulled up: ${plain(orders)}`);
  assert.ok(Math.abs(robust(orders) - 1.5) < 0.015, `robust: ${robust(orders)}`);
});

test("festival hours are divided out of the weekend factor", () => {
  const start = new Date(2026, 2, 3, 0).getTime(); // Tuesday and Wednesday, snacks x2
  const festivals = [{ startDate: new Date(start), endDate: new Date(start + 48 * HOUR), categoryImpacts: [{ category: "snacks", multiplier: 2 }] }];
  const orders = storeOrders({ units: (t) => (t >= start && t < start + 48 * HOUR ? 8 : null) });
  assert.ok(plain(orders) < 1.4, `plain day totals are pulled down: ${plain(orders)}`);
  assert.equal(robust(orders, { festivals }), 1.5);
});

test("today's hours are ignored, so a stalled order feed does not read as zero weekday demand", () => {
  const today = new Date(NOW);
  today.setHours(0, 0, 0, 0);
  assert.equal(robust(storeOrders({ to: today.getTime() })), 1.5);
  assert.equal(robust(storeOrders({ units: (t) => (t >= today.getTime() ? 50 : null) })), 1.5);
});

test("history before the store's first order is unknown, not zero demand", () => {
  // Opened Thursday 5 March: Thu, Fri, Mon, Tue are weekdays; Sat, Sun the weekend.
  assert.equal(robust(storeOrders({ from: new Date(2026, 2, 5, 0).getTime() })), 1.5);
});

test("too little history keeps the fallback factor", () => {
  const orders = storeOrders({ from: new Date(2026, 2, 9, 0).getTime() }); // Monday and Tuesday only
  assert.equal(robust(orders, { fallback: { snacks: 1.2 } }), 1.2);
  assert.equal(robust([], { fallback: { snacks: 1.2 } }), 1.2);
});

test("modelWeekendProfile cleans each store's factors at its own cutoff and skips stores without one", () => {
  const areas = [{ _id: "s1", city: "Testville" }, { _id: "s2", city: "Testville" }];
  const orders = storeOrders();
  const { weekendFactorsByArea, hourShares } = model.modelWeekendProfile({
    areas,
    orders,
    categories: ["snacks"],
    now: NOW,
    cutoffFor: (id) => (id === "s1" ? NOW : undefined),
    weekendFactorsByArea: { s1: { snacks: 1.1 } },
  });
  assert.deepEqual(Object.keys(weekendFactorsByArea), ["s1"]);
  assert.equal(weekendFactorsByArea.s1.snacks, 1.5);
  // The pattern is re-measured with the cleaned factor: flat, as the orders are.
  for (const share of hourShares.snacks) assert.ok(Math.abs(share - 1 / 24) < 1e-9);
});
