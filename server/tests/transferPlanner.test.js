const test = require("node:test");
const assert = require("node:assert/strict");

const { chanceAtLeast, expectedSales, shortage, transferWorth } = require("../src/engine/recommender/stockOutlook");
const { planTransfers, hoursUntilEmpty } = require("../src/engine/recommender/transferPlanner");

const steady = (perDay) => ({ usual: Array(24).fill(perDay / 24), multiples: { 3: 1, 12: 1, 24: 1 }, lumpiness: 1.5 });
const store = (id, km, stock, extra = {}) => ({ id, coordinates: [77.6 + km / 108.5, 12.9], shelves: { milk: { stock, reserve: 5 } }, ...extra });
const plan = (stores, perDay, options = {}) =>
  planTransfers({ stores, readings: new Map(stores.map((s) => [`${s.id}|milk`, steady(perDay[s.id])])), ...options });

test("the chance of selling a unit falls with every unit already there", () => {
  let last = 1;
  for (let k = 1; k < 60; k++) {
    const p = chanceAtLeast(k, 20, 60);
    assert.ok(p <= last && p >= 0);
    last = p;
  }
  assert.ok(chanceAtLeast(20, 20, 60) > 0.35 && chanceAtLeast(20, 20, 60) < 0.6);
  assert.equal(chanceAtLeast(1, 0, 0), 0);
});

test("expected sales follow the 3, 12 and 24 hour forecasts and carry on after a day", () => {
  const usual = Array(24).fill(1);
  const m = { 3: 3, 12: 1.8, 24: 1.4 };
  assert.equal(expectedSales(usual, m, 3), 9);
  assert.ok(Math.abs(expectedSales(usual, m, 24) - 33.6) < 1e-9);
  assert.ok(Math.abs(expectedSales(usual, m, 48) - 57.6) < 1e-9);
  for (let h = 1; h < 48; h++) assert.ok(expectedSales(usual, m, h) >= expectedSales(usual, m, h - 1));
});

test("a nearly empty store is short, a full one isn't", () => {
  assert.ok(shortage(5, 40, 1.5).units > 30);
  assert.ok(shortage(5, 40, 1.5).chance > 0.95);
  assert.ok(shortage(150, 40, 1.5).units < 0.1);
});

test("says how many hours are left", () => {
  const r = steady(48);
  assert.equal(hoursUntilEmpty(0, r.usual, r.multiples), 0);
  assert.equal(hoursUntilEmpty(10, r.usual, r.multiples), 5);
  assert.equal(hoursUntilEmpty(100, r.usual, r.multiples), null);
});

test("takes stock from the store that can spare it, not from the nearest", () => {
  const [p, ...rest] = plan([store("empty", 0, 5), store("near", 1, 45), store("far", 6, 300)], { empty: 60, near: 60, far: 60 });
  assert.equal(rest.filter((r) => r.targetId === "empty").length, 0);
  assert.equal(p.targetId, "empty");
  assert.equal(p.best.sourceId, "far");
  assert.ok(p.best.units >= 50);
});

test("with equal stores, the nearer one sends", () => {
  const [p] = plan([store("empty", 0, 5), store("far", 9, 300), store("near", 2, 300)], { empty: 60, near: 60, far: 60 });
  assert.equal(p.best.sourceId, "near");
});

test("a sender risks few of its own sales, and never its reserve", () => {
  const [p] = plan([store("empty", 0, 5), store("a", 2, 100)], { empty: 60, a: 60 });
  assert.ok(p.best.lost < p.best.saved / 4, `saves ${p.best.saved}, loses ${p.best.lost}`);
  assert.equal(plan([store("empty", 0, 5), store("a", 2, 30)], { empty: 60, a: 60 }).find((x) => x.targetId === "empty").best, null);
  const move = transferWorth({ stock: 100, reserve: 90, cover: 1, keeps: null, lumpiness: 1 }, { stock: 0, cover: 60, keeps: null, lumpiness: 1 }, {});
  assert.equal(move.units, 10);
});

test("two short stores don't get the same units promised", () => {
  const stores = [store("x", 0, 2), store("y", 1, 2), store("full", 3, 220)];
  const plans = plan(stores, { x: 60, y: 60, full: 60 });
  const sent = plans.filter((p) => p.best?.sourceId === "full").reduce((a, p) => a + p.best.units, 0);
  assert.ok(sent > 60 && sent <= 220 - 5, `sent ${sent}`);
  assert.ok(plans.every((p) => p.best?.sourceId !== "x" && p.best?.sourceId !== "y"));
});

test("fresh food goes where it will be sold in time", () => {
  const stores = [store("short", 0, 30), store("a", 3, 400), store("b", 3.1, 120)];
  const perDay = { short: 60, a: 30, b: 60 };
  const fresh = plan(stores, perDay, { freshShare: () => 1 })[0];
  const dry = plan(stores, perDay)[0];
  assert.equal(fresh.best.sourceId, "a"); // it would have thrown most of it away
  assert.ok(fresh.best.wasteAvoided > 10);
  assert.ok(fresh.best.units >= dry.best.units);
  assert.equal(dry.best.wasteAvoided, 0);
});

test("a big shortage is sent in one go, not in pieces", () => {
  const at = (stock) => [store("busy", 0, stock), store("full", 3, 6000)];
  const [p] = plan(at(10), { busy: 900, full: 100 });
  assert.ok(p.best.units > 850, `sends ${p.best.units}`);
  const after = plan(at(10 + p.best.units - 30), { busy: 900, full: 100 }); // and 30 sold since
  assert.ok(after.every((x) => x.best === null), "asks again right after");
});

test("says so when no store can help", () => {
  const plans = plan([store("a", 0, 5), store("b", 2, 6)], { a: 60, b: 60 });
  assert.equal(plans.length, 2);
  assert.ok(plans.every((p) => p.best === null && p.chance > 0.9 && p.shortUnits > 40));
});

test("keeps to its own trading group, neighbours and what was dismissed", () => {
  const perDay = { empty: 60, a: 60, b: 60 };
  const stores = (extra, a = {}) => [store("empty", 0, 5, extra), store("a", 1, 300, a), store("b", 5, 300)];
  assert.equal(plan(stores({}), perDay)[0].best.sourceId, "a");
  assert.equal(plan(stores({ neighbors: ["b"] }), perDay)[0].best.sourceId, "b");
  assert.equal(plan(stores({}, { group: true }), perDay)[0].best.sourceId, "b");
  assert.equal(plan(stores({}), perDay, { skip: (t, c, s) => s === "a" })[0].best.sourceId, "b");
});

test("an open suggestion keeps its sender unless another is clearly better", () => {
  const perDay = { empty: 60, a: 60, b: 60 };
  const stores = [store("empty", 0, 5), store("a", 2, 300), store("b", 3, 300)];
  assert.equal(plan(stores, perDay, { current: new Map([["empty|milk", "b"]]) })[0].best.sourceId, "b");
  const drained = [store("empty", 0, 5), store("a", 2, 300), store("b", 3, 70)];
  assert.equal(plan(drained, perDay, { current: new Map([["empty|milk", "b"]]) })[0].best.sourceId, "a");
});
