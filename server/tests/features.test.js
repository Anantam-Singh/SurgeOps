const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildFeatureVector,
  sameHourMedian,
  toDayType,
  describeFeature,
  FEATURE_NAMES,
} = require("../src/engine/ml/features");

test("every model feature has a plain-language description for explanations", () => {
  for (const name of FEATURE_NAMES) {
    const text = describeFeature(name);
    assert.doesNotMatch(text, /[A-Z]/, `${name} should read as plain words, got "${text}"`);
    assert.notEqual(text.replace(/\s/g, ""), name.toLowerCase(), `${name} needs its own description`);
  }
  assert.equal(describeFeature("sameHourMedian"), "usual demand at this hour");
  assert.equal(describeFeature("someNewFeature"), "some new feature"); // unknown keys still readable
});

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
  // Usual demand for the hour falls back to the latest hour when not given.
  assert.equal(withValues[FEATURE_NAMES.indexOf("sameHourMedian")], 37);
});

test("sameHourMedian is the median of known days and skips unknown (null) ones", () => {
  assert.equal(sameHourMedian([4, 9, 5, 100, 6]), 6); // one spike day doesn't move it
  assert.equal(sameHourMedian([4, null, 8, null, null]), 6);
  assert.equal(sameHourMedian([0, 0, 0, 0, 0], 7), 0); // a real zero is not "unknown"
  assert.equal(sameHourMedian([null, null], 7), 7); // brand-new store: fall back
});

test("expectedDemand is usual demand times the festival boost", () => {
  const vector = buildFeatureVector({
    referenceTime: new Date("2026-01-12T10:00:00"),
    area: { capacity: { maxUnits: 1000, currentUnits: 500 } },
    categoryIndex: 0,
    festivalMultiplier: 2.5,
    recentVelocity: 9,
    sameHourMedian: 8,
  });
  assert.equal(vector[FEATURE_NAMES.indexOf("expectedDemand")], 20);
});

test("toDayType converts demand between weekday and weekend levels", () => {
  const sat = new Date(2026, 0, 10, 12); // Saturday
  const mon = new Date(2026, 0, 12, 12); // Monday
  assert.equal(toDayType(40, mon, sat, 1.25), 50);
  assert.equal(toDayType(50, sat, mon, 1.25), 40);
  assert.equal(toDayType(40, mon, mon, 1.25), 40);
  assert.equal(toDayType(40, mon, sat), 40); // no factor, no change
});
