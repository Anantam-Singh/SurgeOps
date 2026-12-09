const test = require("node:test");
const assert = require("node:assert/strict");

const { effectiveThreshold } = require("../src/config/thresholds");

const cfg = {
  defaults: { surgePctThreshold: 50, windowMinutes: 60 },
  byCategory: { snacks: { surgePctThreshold: 30 } },
  sensitivityMultipliers: { low: 1.2, medium: 1.0, high: 0.8 },
};

test("falls back to the config default when nothing more specific applies", () => {
  const area = { config: {} };
  assert.equal(effectiveThreshold(cfg, area, "beverages"), 50);
});

test("a per-category threshold overrides the default", () => {
  const area = { config: {} };
  assert.equal(effectiveThreshold(cfg, area, "snacks"), 30);
});

test("an area-level override beats the per-category threshold", () => {
  const area = { config: { surgePctThreshold: 70 } };
  assert.equal(effectiveThreshold(cfg, area, "snacks"), 70);
});

test("sensitivity multiplier scales the threshold (high sensitivity lowers it)", () => {
  const area = { config: { surgeSensitivity: "high" } };
  assert.equal(effectiveThreshold(cfg, area, "beverages"), 40); // 50 * 0.8
});

test("an enrichment multiplier divides the threshold (surge easier under high demand)", () => {
  const area = {
    config: {},
    metadata: { enrichment: { categoryMultipliers: { beverages: { multiplier: 2 } } } },
  };
  assert.equal(effectiveThreshold(cfg, area, "beverages"), 25); // 50 / 2
});
