const test = require("node:test");
const assert = require("node:assert/strict");

const model = require("../src/engine/ml/demandForecastModel");
const { FEATURE_NAMES, robustLevel } = require("../src/engine/ml/features");

const HOUR = 60 * 60 * 1000;
const T = new Date("2026-03-10T15:00:00").getTime();
const area = { _id: "s1", city: "Testville", capacity: { maxUnits: 1000, currentUnits: 400 } };
const festivals = [
  { startDate: new Date(T - 2 * HOUR), endDate: new Date(T + HOUR), categoryImpacts: [{ category: "snacks", multiplier: 2 }] },
];

// A store that opened 60 hours ago: one order per hour, half past, varying qty.
const qtyAt = (k) => ((k * 7) % 11) + 1;
const orders = [];
for (let k = 60; k >= 1; k--) {
  orders.push({
    areaId: "s1",
    placedAt: new Date(T - k * HOUR + 30 * 60 * 1000),
    items: [{ category: "snacks", qty: qtyAt(k) }, { category: "beverages", qty: 2 }],
  });
}

// The hourly pattern a training run would store with the model; live
// forecasts reuse it, so the parity checks pass the same one to both sides.
const hourShares = model.computeHourShares({ areas: [area], orders, categories: ["snacks", "beverages"], now: T });

async function trainingRowEndingAt(end, category, weekendFactors = {}) {
  const rows = await model.buildTrainingRows({
    areas: [area],
    orders,
    categories: [category],
    festivalsByCity: { Testville: festivals },
    now: end,
    lookbackDays: 1,
    weekendFactorsByArea: { s1: weekendFactors },
    hourShares,
  });
  return rows.find((r) => r.windowEnd.getTime() === end);
}

test("live features for the next hour equal the training row for that hour (no train/serve skew)", async () => {
  for (const category of ["snacks", "beverages"]) {
    const row = await trainingRowEndingAt(T, category);
    const live = model.buildLiveFeatures({ area, category, orders, festivals, referenceTime: new Date(T - HOUR), hourShares });
    assert.deepEqual(live, row.features, category);
  }
});

test("live features are stamped with the forecast window's end, not its start", () => {
  const live = model.buildLiveFeatures({ area, category: "snacks", orders, festivals, referenceTime: new Date(T - HOUR) });
  assert.equal(live[FEATURE_NAMES.indexOf("hourOfDay")], new Date(T).getHours());
  assert.equal(live[FEATURE_NAMES.indexOf("festivalMultiplier")], 2);
});

test("sameHourMedian ignores days before the store's first order instead of counting them as zero", () => {
  const live = model.buildLiveFeatures({ area, category: "snacks", orders, festivals, referenceTime: new Date(T - HOUR) });
  // Only 1 and 2 days back exist (store is 60h old): median of those two hours.
  const expected = (qtyAt(25) + qtyAt(49)) / 2;
  assert.equal(live[FEATURE_NAMES.indexOf("sameHourMedian")], expected);
  assert.equal(live[FEATURE_NAMES.indexOf("recentVelocity")], qtyAt(2));
});

test("weekend-adjusted features still match between training and live prediction", async () => {
  const row = await trainingRowEndingAt(T, "snacks", { snacks: 1.5 });
  const live = model.buildLiveFeatures({ area, category: "snacks", orders, festivals, referenceTime: new Date(T - HOUR), weekendFactor: 1.5, hourShares });
  assert.deepEqual(live, row.features);
  // T is a Tuesday: 1 day back is Monday, 2 days back is Sunday, which counts ÷1.5.
  assert.equal(live[FEATURE_NAMES.indexOf("sameHourMedian")], (qtyAt(25) + qtyAt(49) / 1.5) / 2);
  // expectedDemand = usual level × the active festival's boost (2 for snacks).
  assert.equal(live[FEATURE_NAMES.indexOf("expectedDemand")], 2 * live[FEATURE_NAMES.indexOf("sameHourMedian")]);
});

test("profileDemand spreads the store's daily volume over the hourly pattern; recentVsProfile flags a running surge", () => {
  // Six days of exactly 4 beverage units every hour, then 20 in the hour just finished.
  const steady = [];
  for (let k = 6 * 24; k >= 1; k--) {
    steady.push({ areaId: "s1", placedAt: new Date(T - k * HOUR + 30 * 60 * 1000), items: [{ category: "beverages", qty: k === 1 ? 20 : 4 }] });
  }
  const flat = { beverages: new Array(24).fill(1 / 24) };
  const live = model.buildLiveFeatures({ area, category: "beverages", orders: steady, festivals, referenceTime: new Date(T), hourShares: flat });
  // Daily level = 96: the 20-unit hour is far above its expected 4, so it counts
  // as 4 (to within the two re-estimation passes) → 96 / 24 per hour.
  close(live[FEATURE_NAMES.indexOf("profileDemand")], 4, 1e-4);
  // Last hour ran at 20 against a normal of 4: (20 + 1) / (4 + 1).
  close(live[FEATURE_NAMES.indexOf("recentVsProfile")], 21 / 5, 1e-4);
});

function close(actual, expected, tol, message) {
  assert.ok(Math.abs(actual - expected) <= tol, `${message ?? ""} expected ${expected}, got ${actual}`);
}

test("robustLevel is a plain ratio of sums when nothing stands out, and shrugs off a surge hour", () => {
  // 12 units over hours carrying 0.4 of a day → 30 a day.
  close(robustLevel([3, 5, 4], [0.1, 0.2, 0.1], 2.5), 30, 1e-9);
  // A day of 10 units/hour with one hour at 100: the level stays ~240, not 330.
  const units = [...new Array(23).fill(10), 100];
  close(robustLevel(units, new Array(24).fill(1 / 24), 2.5), 240, 1);
  assert.equal(robustLevel([1, 2], [0, 0], 2.5), null);
});

test("the hour before a festival is not a festival hour (judged at the window's midpoint)", () => {
  // The festival runs [T - 2h, T + 1h).
  const at = (h) =>
    model.buildLiveFeatures({ area, category: "snacks", orders, festivals, referenceTime: new Date(T + h * HOUR), hourShares })[
      FEATURE_NAMES.indexOf("festivalMultiplier")
    ];
  assert.equal(at(-3), 1, "[T-3h, T-2h) ends as the festival starts");
  assert.equal(at(-2), 2, "first festival hour");
  assert.equal(at(0), 2, "last festival hour");
  assert.equal(at(1), 1, "first hour after");
});

test("a festival doesn't read as a surge, and is taken out of the store's usual level", () => {
  // Six days of 4 beverage units an hour; the last hour, inside a 2x beverage
  // festival that also covers the coming hour, sold 8: exactly what's expected.
  const steady = [];
  for (let k = 6 * 24; k >= 1; k--) {
    steady.push({ areaId: "s1", placedAt: new Date(T - k * HOUR + 30 * 60 * 1000), items: [{ category: "beverages", qty: k === 1 ? 8 : 4 }] });
  }
  const festival = [{ startDate: new Date(T - HOUR), endDate: new Date(T + HOUR), categoryImpacts: [{ category: "beverages", multiplier: 2 }] }];
  const flat = { beverages: new Array(24).fill(1 / 24) };
  const live = model.buildLiveFeatures({ area, category: "beverages", orders: steady, festivals: festival, referenceTime: new Date(T), hourShares: flat });
  close(live[FEATURE_NAMES.indexOf("recentVsProfile")], 1, 1e-9);
  // Normal 4 an hour (the festival hour counts as 8 / 2), × 2 for the festival ahead.
  close(live[FEATURE_NAMES.indexOf("profileDemand")], 8, 1e-9);
});

test("the shared hourly pattern ignores festivals", () => {
  // A week of 4 snacks every hour, except a 2x festival evening selling 8 an
  // hour: the pattern should still be flat.
  const busy = [];
  for (let k = 7 * 24; k >= 1; k--) {
    busy.push({ areaId: "s1", placedAt: new Date(T - k * HOUR + 30 * 60 * 1000), items: [{ category: "snacks", qty: k <= 6 ? 8 : 4 }] });
  }
  const evening = [{ startDate: new Date(T - 6 * HOUR), endDate: new Date(T), categoryImpacts: [{ category: "snacks", multiplier: 2 }] }];
  const shares = model.computeHourShares({
    areas: [area], orders: busy, categories: ["snacks"], now: T, festivalsByCity: { Testville: evening },
  }).snacks;
  for (const share of shares) close(share, 1 / 24, 1e-12);
});

test("v10: the hour three back vs its normal is an input, so the model sees how long a surge has run", () => {
  // Six days of 4 beverage units an hour, but 20 in the hour three back ([T-3h, T-2h)).
  const steady = [];
  for (let k = 6 * 24; k >= 1; k--) {
    steady.push({ areaId: "s1", placedAt: new Date(T - k * HOUR + 30 * 60 * 1000), items: [{ category: "beverages", qty: k === 3 ? 20 : 4 }] });
  }
  const flat = { beverages: new Array(24).fill(1 / 24) };
  const live = model.buildLiveFeatures({ area, category: "beverages", orders: steady, festivals, referenceTime: new Date(T), hourShares: flat });
  close(live[FEATURE_NAMES.indexOf("thirdHourVsProfile")], 21 / 5, 1e-4);
  close(live[FEATURE_NAMES.indexOf("priorVsProfile")], 1, 1e-4);
  close(live[FEATURE_NAMES.indexOf("recentVsProfile")], 1, 1e-4);
});

test("v10: surge hours are taken out of the shared hourly pattern", () => {
  // Six stores selling 10 snacks every hour for a week; one of them surges to
  // 40 at 19:00 on four days. Left in, the surges lift 19:00's share by ~27%.
  const stores = [1, 2, 3, 4, 5, 6].map((i) => ({ _id: `p${i}`, city: "Testville" }));
  const week = [];
  for (const s of stores) {
    for (let k = 7 * 24; k >= 1; k--) {
      const start = new Date(T - k * HOUR);
      const surge = s._id === "p1" && start.getHours() === 19 && k > 3 * 24;
      week.push({ areaId: s._id, placedAt: new Date(start.getTime() + 30 * 60 * 1000), items: [{ category: "snacks", qty: surge ? 40 : 10 }] });
    }
  }
  const shares = model.computeHourShares({ areas: stores, orders: week, categories: ["snacks"], now: T }).snacks;
  close(shares.reduce((a, b) => a + b, 0), 1, 1e-12);
  close(shares[19], 1 / 24, 0.0015, "19:00");
  close(shares[3], 1 / 24, 0.0002, "03:00");
});

test("v10: lumpy orders at busy hours are not mistaken for surges in the hourly pattern", () => {
  // Every hour swings between nothing and a big multi-unit hour: 0 or 40 in the
  // day (12 hours), 0 or 10 at night. A plain Poisson test would cut the day's
  // 40s (far above 20 for Poisson counts) and halve the day's share; measured
  // lumpiness keeps them, so the day stays 4x the night.
  const lumpy = [];
  for (let k = 8 * 24; k >= 1; k--) {
    const start = new Date(T - k * HOUR);
    const day = start.getHours() >= 8 && start.getHours() < 20;
    const high = Math.floor(k / 24) % 2 === 0;
    const qty = high ? (day ? 40 : 10) : 0;
    if (qty) lumpy.push({ areaId: "s1", placedAt: new Date(start.getTime() + 30 * 60 * 1000), items: [{ category: "snacks", qty }] });
  }
  const shares = model.computeHourShares({ areas: [area], orders: lumpy, categories: ["snacks"], now: T }).snacks;
  close(shares[12] / shares[2], 4, 1e-9, "day ÷ night");
});

test("v11: the weekday inputs see a store that is twice as busy on one weekday", () => {
  const weekday = new Date(T).getDay();
  const sales = [];
  for (let k = 14 * 24 + 2; k >= 1; k--) {
    const start = new Date(T - k * HOUR);
    sales.push({ areaId: "s1", placedAt: new Date(start.getTime() + 30 * 60 * 1000), items: [{ category: "snacks", qty: start.getDay() === weekday ? 20 : 10 }] });
  }
  const at = (orders) => {
    const live = model.buildLiveFeatures({ area, category: "snacks", orders, festivals: [], referenceTime: new Date(T), hourShares });
    return [live[FEATURE_NAMES.indexOf("sameHourLastWeek")], live[FEATURE_NAMES.indexOf("weekdayVsUsual")]];
  };
  const [lastWeek, ratio] = at(sales);
  assert.ok(lastWeek > 10, `${lastWeek}`);
  assert.ok(ratio > 1.2, `${ratio}`);
  // Less than a week of history: nothing to compare with yet.
  assert.equal(at(sales.filter((o) => o.placedAt > T - 5 * 24 * HOUR))[1], 1);
});
