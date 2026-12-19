const test = require("node:test");
const assert = require("node:assert/strict");

const {
  classificationMetrics,
  rocAuc,
  averagePrecision,
  regressionMetrics,
  skillScore,
  spearman,
} = require("../eval/metrics");
const { buildWorld } = require("../eval/syntheticWorld");

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test("classificationMetrics computes the confusion-matrix scores", () => {
  // 3 TP, 1 FP, 4 TN, 2 FN
  const s = [
    ...Array(3).fill({ truth: true, predicted: true }),
    { truth: false, predicted: true },
    ...Array(4).fill({ truth: false, predicted: false }),
    ...Array(2).fill({ truth: true, predicted: false }),
  ];
  const m = classificationMetrics(s);
  assert.deepEqual([m.tp, m.fp, m.tn, m.fn], [3, 1, 4, 2]);
  close(m.accuracy, 0.7);
  close(m.precision, 0.75);
  close(m.recall, 0.6);
  close(m.f1, (2 * 0.75 * 0.6) / 1.35);
  close(m.specificity, 0.8);
  close(m.falsePositiveRate, 0.2);
  close(m.mcc, (3 * 4 - 1 * 2) / Math.sqrt(4 * 5 * 5 * 6));
});

test("classificationMetrics returns 0 rather than NaN when nothing is predicted", () => {
  const m = classificationMetrics([{ truth: true, predicted: false }, { truth: false, predicted: false }]);
  assert.equal(m.precision, 0);
  assert.equal(m.f1, 0);
});

test("rocAuc is 1 for perfect ranking, 0.5 for ties, and handles partial overlap", () => {
  assert.equal(rocAuc([{ truth: false, score: 1 }, { truth: true, score: 2 }]), 1);
  assert.equal(rocAuc([{ truth: false, score: 1 }, { truth: true, score: 1 }]), 0.5);
  // positives {3, 1}, negatives {2, 0}: 3 of 4 pairs ranked correctly
  assert.equal(
    rocAuc([{ truth: true, score: 3 }, { truth: true, score: 1 }, { truth: false, score: 2 }, { truth: false, score: 0 }]),
    0.75
  );
  assert.equal(rocAuc([{ truth: true, score: 1 }]), null);
});

test("averagePrecision matches the step-wise definition", () => {
  // ranked: T, F, T -> precision at hits: 1/1, 2/3 -> AP = (1 + 2/3) / 2
  const ap = averagePrecision([{ truth: true, score: 3 }, { truth: false, score: 2 }, { truth: true, score: 1 }]);
  close(ap, (1 + 2 / 3) / 2);
});

test("regressionMetrics computes MAE, RMSE, WAPE, bias, R² and tolerance hit rate", () => {
  const m = regressionMetrics([10, 20, 0, 5], [12, 15, 1, 5]);
  close(m.mae, 2);
  close(m.rmse, Math.sqrt((4 + 25 + 1 + 0) / 4));
  close(m.bias, (2 - 5 + 1 + 0) / 4);
  close(m.wape, 8 / 35);
  close(m.forecastAccuracy, 1 - 8 / 35);
  // within max(2, 20%): 10->12 yes, 20->15 no (|5| > 4), 0->1 yes, 5->5 yes
  close(m.withinTolerance, 0.75);
  const mean = 35 / 4;
  const ssTot = [10, 20, 0, 5].reduce((a, x) => a + (x - mean) ** 2, 0);
  close(m.r2, 1 - 30 / ssTot);
});

test("skillScore and spearman behave at their extremes", () => {
  assert.equal(skillScore(0, 4), 1);
  assert.equal(skillScore(4, 4), 0);
  assert.equal(skillScore(1, 0), null);
  close(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  close(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
});

test("synthetic benchmark is deterministic and its labels follow the >=1.5x rule", () => {
  const a = buildWorld({ seed: 7, days: 7, warmupDays: 5, eventsPerSeries: 2 });
  const b = buildWorld({ seed: 7, days: 7, warmupDays: 5, eventsPerSeries: 2 });
  assert.equal(a.orders.length, b.orders.length);
  assert.deepEqual(a.events, b.events);
  for (const t of a.truth.values()) assert.equal(t.isSurge, t.multiplier >= 1.5);
  // Units recorded per hour equal the orders generated for that hour.
  const total = [...a.units.values()].reduce((x, y) => x + y, 0);
  const fromOrders = a.orders.reduce((x, o) => x + o.items[0].qty, 0);
  assert.equal(total, fromOrders);
});
