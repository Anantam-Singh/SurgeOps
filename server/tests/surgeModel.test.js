const test = require("node:test");
const assert = require("node:assert/strict");

const { readNetwork, keyOf, sharesFrom, HISTORY_HOURS } = require("../src/engine/ml/networkReader");
const { detectWithModel } = require("../src/engine/detectors/trainedDetector");
const { HistGradientBoosting } = require("../src/engine/ml/gbm");

const NOW = new Date(2026, 5, 17, 19, 0); // a Wednesday evening
const HOUR = 3600e3;
const CFG = { defaults: { surgePctThreshold: 50 }, sensitivityMultipliers: { low: 1.2, medium: 1, high: 0.8 } };
const day = Array.from({ length: 24 }, (_, h) => (h < 6 ? 0.2 : h < 17 ? 1 : h < 22 ? 2 : 0.5));
const total = day.reduce((a, b) => a + b, 0);
const profile = { hourShares: { milk: day.map((v) => v / total), snacks: day.map((v) => v / total) }, weekendFactorsByArea: {} };
const stores = ["a", "b", "c"].map((id) => ({ id, city: "x" }));

/** Ordinary sales with some unevenness; `change(store, category, k, usual)` alters single hours. */
function read({ perHour = 10, change = () => null, now = NOW, known = HISTORY_HOURS, ...rest } = {}) {
  const units = new Map();
  for (const { id } of stores) for (const category of ["milk", "snacks"]) {
    units.set(keyOf(id, category), Float64Array.from({ length: HISTORY_HOURS }, (_, k) => {
      const usual = perHour * day[new Date(now - (k + 1) * HOUR).getHours()];
      return k >= known ? 0 : change(id, category, k, usual) ?? Math.round(usual * (1 + 0.15 * Math.sin(k * 7 + id.charCodeAt(0))));
    }));
  }
  return readNetwork({ stores, units, known: new Map(stores.map((s) => [s.id, known])), now, profile, ...rest });
}
const detect = (reading, config = {}) => detectWithModel({ reading, area: { _id: "a", config }, category: "milk", cfg: CFG });
const rush = (times) => (id, category, k, usual) => (id === "a" && category === "milk" && k < 2 ? Math.round(usual * times) : null);

test("an ordinary evening raises no alert in any store", () => {
  for (const reading of read().values()) assert.equal(detect(reading).surgeDetected, false);
});

test("three times the usual sales is a sure, critical surge in that store only", () => {
  const readings = read({ change: rush(3) });
  const result = detect(readings.get("a|milk"));
  assert.equal(result.surgeDetected, true);
  assert.equal(result.severity, "critical");
  assert.ok(result.chance > 0.9, `chance ${result.chance}`);
  assert.ok(Math.abs(result.baselineDemand - 20) < 3, `normal ${result.baselineDemand}`);
  assert.equal(detect(readings.get("b|milk")).surgeDetected, false);
  assert.equal(detect(readings.get("a|snacks")).surgeDetected, false);
});

test("a rush in the middle of the night is a surge too", () => {
  const night = new Date(2026, 5, 17, 3, 0);
  const result = detect(read({ now: night, change: (id, c, k) => (id === "a" && c === "milk" && k === 0 ? 25 : null) }).get("a|milk"));
  assert.equal(result.surgeDetected, true);
});

test("a single basket in a quiet hour is not a surge", () => {
  const night = new Date(2026, 5, 17, 3, 0);
  const result = detect(read({ perHour: 1, now: night, change: (id, c, k) => (id === "a" && c === "milk" && k === 0 ? 2 : null) }).get("a|milk"));
  assert.equal(result.surgeDetected, false);
});

test("an uncertain surge stays a warning, so it can't change prices", () => {
  const reading = read({ change: rush(3) }).get("a|milk");
  let checked = 0;
  for (let times = 1; times <= 3; times += 0.05) {
    const r = detect(read({ change: rush(times) }).get("a|milk"));
    if (!r.surgeDetected || r.chance >= 0.5) continue;
    checked++;
    assert.equal(r.severity, "warning");
  }
  assert.ok(checked > 0, "no uncertain surge was tried");
  assert.equal(detect(reading).severity, "critical");
});

test("a store set to low sensitivity needs more certainty than one set to high", () => {
  const reading = read({ change: rush(1.6) }).get("a|milk");
  assert.ok(detect(reading, { surgeSensitivity: "low" }).chanceNeeded > detect(reading, { surgeSensitivity: "high" }).chanceNeeded);
});

test("stores with less than five days of sales, and categories first sold today, get no reading", () => {
  assert.equal(read({ known: 4 * 24 }).size, 0);
  assert.equal(read({ known: 6 * 24 }).size, 6);
  const readings = read({ change: (id, c, k) => (id === "a" && c === "milk" ? (k < 5 ? 9 : 0) : null) });
  assert.equal(readings.has("a|milk"), false);
  assert.equal(readings.has("b|milk"), true);
});

test("between two clock hours, normal is part of each", () => {
  const shares = Array.from({ length: 24 }, (_, h) => h);
  assert.deepEqual(sharesFrom(shares, 0), shares);
  assert.equal(sharesFrom(shares, 30)[10], 10.5);
  assert.equal(sharesFrom(shares, 15)[23], 0.75 * 23);
});

test("expects the evening's sales next, more of them after a rush", () => {
  const calm = read().get("a|milk");
  const busy = read({ change: rush(3) }).get("a|milk");
  const evening = calm.usual.slice(0, 3).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(evening - 60) < 8, `usual ${evening}`);
  assert.ok(Math.abs(calm.multiples[3] - 1) < 0.2);
  assert.ok(busy.multiples[3] > 1.4 && busy.multiples[24] < busy.multiples[3]);
});

test("a logistic model gives chances, and can't be fitted here", () => {
  const trees = [[{ feature: 0, threshold: 1, left: 1, right: 2 }, { value: -2 }, { value: 2 }]];
  const model = HistGradientBoosting.load({ options: { loss: "logistic" }, baseline: 0, trees, gains: [] });
  const [low, high] = model.predict([[1], [1.1]]);
  assert.ok(Math.abs(low - 1 / (1 + Math.exp(2))) < 1e-9);
  assert.ok(Math.abs(high - 1 / (1 + Math.exp(-2))) < 1e-9);
  assert.throws(() => new HistGradientBoosting({ loss: "logistic" }).fit([[1]], [1]));
});
