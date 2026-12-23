const test = require("node:test");
const assert = require("node:assert/strict");
const { forecastDay, recentAccuracy, corrections } = require("../src/engine/dailyForecast");

const PATTERN = [80, 80, 90, 90, 100, 140, 120]; // averages 100
const days = (n, make) => Array.from({ length: n }, (_, d) => make(d));
const regular = days(21, (d) => [[PATTERN[d % 7], PATTERN[d % 7] * 2], [PATTERN[d % 7] * 3, 0]]);

test("with one week of sales, that week repeats exactly", () => {
  const plain = days(9, (d) => [[PATTERN[d % 7]]]);
  assert.deepEqual(forecastDay(plain), [[90]]);
  assert.deepEqual(forecastDay(plain, 2), [[90]]);
});

test("follows a shop's weekly pattern, for either of the next two days", () => {
  // The shared model expects real, uneven sales, so a perfectly regular week isn't repeated to the unit.
  const near = (rows, expected) =>
    rows.flat().forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= 0.15 * expected[i], `${v} against ${expected[i]}`));
  near(forecastDay(regular), [80, 160, 240, 0]);
  near(forecastDay(regular.slice(0, 19)), [140, 280, 420, 0]); // day 19 is a peak day
  near(forecastDay(regular.slice(0, 18), 2), [140, 280, 420, 0]);
  assert.ok(recentAccuracy(regular) > 0.9);
});

test("the shared model is never asked for more than the last 14 days need", () => {
  for (const n of [7, 13, 14, 15, 28]) for (const ahead of [1, 2]) {
    const rows = forecastDay(days(n, (d) => [[PATTERN[d % 7]], [40]]), ahead);
    assert.ok(rows.flat().every((v) => Number.isInteger(v) && v > 0), `${n} days, ${ahead} ahead`);
  }
});

test("no forecast before a store has a full week of sales", () => {
  assert.deepEqual(forecastDay(regular.slice(0, 6)), [[null, null], [null, null]]);
  const newStore = regular.map((day, d) => [day[0], d < 16 ? [0, 0] : day[1]]);
  assert.deepEqual(forecastDay(newStore)[1], [null, null]);
  assert.ok(forecastDay(newStore)[0][0] > 0);
  assert.deepEqual(forecastDay([]), []);
});

test("days before a store opened don't lower its forecast", () => {
  const flat = days(21, (d) => [[100], [d < 10 ? 0 : 50]]);
  const [, [units]] = forecastDay(flat);
  assert.ok(units >= 40 && units <= 60, `got ${units}`);
});

test("follows a level that moved, and never divides by zero", () => {
  const grown = days(21, (d) => [[d < 14 ? 100 : 200]]);
  assert.ok(forecastDay(grown)[0][0] > 135);
  assert.deepEqual(forecastDay(days(21, () => [[0]])), [[null]]);
  assert.equal(recentAccuracy(regular.slice(0, 14)), null);
});

test("corrects a category that keeps selling below its forecast, and nothing else", () => {
  // Fruit going out of season: 6% less every day. Snacks stay as they are.
  const uneven = (d) => 1 + 0.05 * Math.sin(d * 2.4);
  const fading = days(28, (d) => [[Math.round(PATTERN[d % 7] * uneven(d)), Math.round(900 * 0.94 ** d)]]);
  for (const ahead of [1, 2]) {
    const [snacks, fruit] = corrections(fading, ahead, 1);
    assert.ok(fruit < 0.95 && fruit >= 0.6, `fruit ${fruit}`);
    assert.ok(Math.abs(snacks - 1) < 0.06, `snacks ${snacks}`);
  }
  assert.deepEqual(corrections(fading.slice(0, 20), 1, 1), [1, 1]); // too few days to judge
  assert.deepEqual(corrections([], 1, 1), []);
  const newStore = fading.map((day, d) => [day[0], d < 24 ? [0, 0] : [50, 50]]);
  assert.ok(corrections(newStore, 1, 1).every(Number.isFinite));
});

test("compares what is still needed with the stock on hand", () => {
  const { buildForecast } = require("../src/modules/analytics/dailyForecast.service");
  const now = new Date(2026, 5, 20, 12);
  const key = (back) => {
    const d = new Date(2026, 5, 20 - back);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const sales = days(22, (back) => ({ areaId: "a", category: "snacks", day: key(back), units: back === 0 ? 30 : 100 }));
  const at = (currentUnits) =>
    buildForecast({ areas: [{ _id: "a", categoryStock: new Map([["snacks", { currentUnits }]]) }], sales, now });
  const result = at(120);
  const [{ today, tomorrow, soldToday, shortBy }] = result.rows;
  assert.equal(soldToday, 30);
  assert.equal(shortBy, today - 30 + tomorrow - 120);
  assert.equal(result.tomorrow, "2026-06-21");
  assert.deepEqual(result.occasions, []);
  assert.equal(at(today - 30 + tomorrow).rows[0].shortBy, 0);
  assert.deepEqual(buildForecast({ areas: [{ _id: "a" }], sales: [], now }).rows, []);
});

test("raises the forecast before an occasion, and only when that is switched on", () => {
  const { occasionsNear, occasionEffect } = require("../src/engine/occasions");
  const calendar = [{ date: "2027-01-15", name: "Makara Sankranti", kind: "feast" }, { date: "2027-01-13", name: "Match", kind: "match" }];
  assert.deepEqual(occasionsNear("2027-01-09", calendar), []);
  assert.deepEqual(occasionsNear("2027-01-12", calendar), [{ name: "Match", kind: "match", daysUntil: 1 }, { name: "Makara Sankranti", kind: "feast", daysUntil: 3 }]);
  assert.deepEqual(occasionsNear("2027-01-16", calendar), []);
  const [match, feast] = [{ kind: "match", daysUntil: 0 }, { kind: "feast", daysUntil: 1 }];
  assert.equal(occasionEffect([match, feast], "produce"), occasionEffect([feast], "produce")); // the stronger one
  assert.ok(occasionEffect([{ kind: "feast", daysUntil: 2 }], "produce") > 1);
  assert.equal(occasionEffect([{ kind: "feast", daysUntil: 2 }], "toys"), 1);
  assert.equal(occasionEffect([], "produce"), 1);

  const { buildForecast } = require("../src/modules/analytics/dailyForecast.service");
  const now = new Date(2026, 11, 22, 12); // tomorrow is two days before Christmas
  const sales = days(21, (back) => ({ areaId: "a", category: "produce", day: `2026-12-${String(21 - back).padStart(2, "0")}`, units: 100 }));
  const forecast = (occasions) => buildForecast({ areas: [{ _id: "a" }], sales, now, occasions });
  assert.equal(forecast(true).occasions[1].name, "Christmas");
  assert.deepEqual(forecast(false).occasions, []);
  assert.ok(forecast(true).rows[0].tomorrow > forecast(false).rows[0].tomorrow);
});

test("every occasion has a real date and a known kind", () => {
  const effects = require("../data/occasion-effects.json");
  const list = require("../data/occasions.json");
  for (const { date, name, kind } of list) assert.ok(name && effects[kind] && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date), date);
  assert.deepEqual(list.map((o) => o.date), list.map((o) => o.date).sort());
});
