const test = require("node:test");
const assert = require("node:assert/strict");

const { buildFeatureVector, FEATURE_NAMES } = require("../src/engine/ml/features");

test("feature vector length matches FEATURE_NAMES (no train/serve skew)", () => {
  const vector = buildFeatureVector({
    referenceTime: new Date("2026-01-10T14:00:00"),
    area: { capacity: { maxUnits: 1000, currentUnits: 400 } },
    categoryIndex: 2,
  });
  assert.equal(vector.length, FEATURE_NAMES.length);
});

test("time features derive from the reference time", () => {
  // 2026-01-11 is a Sunday.
  const vector = buildFeatureVector({
    referenceTime: new Date("2026-01-11T09:30:00"),
    area: { capacity: { maxUnits: 1000, currentUnits: 500 } },
    categoryIndex: 0,
  });
  const [hourOfDay, dayOfWeek, isWeekend] = vector;
  assert.equal(hourOfDay, 9);
  assert.equal(dayOfWeek, 0);
  assert.equal(isWeekend, 1);
});

test("area utilization is a percentage of max capacity", () => {
  const vector = buildFeatureVector({
    referenceTime: new Date("2026-01-12T10:00:00"), // Monday
    area: { capacity: { maxUnits: 1000, currentUnits: 400 } },
    categoryIndex: 1,
  });
  const areaUtilizationPct = vector[FEATURE_NAMES.indexOf("areaUtilizationPct")];
  assert.equal(areaUtilizationPct, 40);
});

test("multiplier and velocity inputs default sensibly and pass through", () => {
  const withDefaults = buildFeatureVector({
    referenceTime: new Date("2026-01-12T10:00:00"),
    area: { capacity: { maxUnits: 0, currentUnits: 0 } },
    categoryIndex: 0,
  });
  assert.equal(withDefaults[FEATURE_NAMES.indexOf("weatherMultiplier")], 1);
  assert.equal(withDefaults[FEATURE_NAMES.indexOf("festivalMultiplier")], 1);
  assert.equal(withDefaults[FEATURE_NAMES.indexOf("recentVelocity")], 0);
  assert.equal(withDefaults[FEATURE_NAMES.indexOf("areaUtilizationPct")], 0); // guards divide-by-zero

  const withValues = buildFeatureVector({
    referenceTime: new Date("2026-01-12T10:00:00"),
    area: { capacity: { maxUnits: 1000, currentUnits: 500 } },
    categoryIndex: 0,
    weatherMultiplier: 1.4,
    festivalMultiplier: 2.0,
    recentVelocity: 37,
  });
  assert.equal(withValues[FEATURE_NAMES.indexOf("weatherMultiplier")], 1.4);
  assert.equal(withValues[FEATURE_NAMES.indexOf("festivalMultiplier")], 2.0);
  assert.equal(withValues[FEATURE_NAMES.indexOf("recentVelocity")], 37);
});
