const test = require("node:test");
const assert = require("node:assert/strict");

const {
  computeDeficit,
  computeSurplus,
  findBestSource,
} = require("../src/engine/recommender/transferRecommender");

function area(id, { lng, lat }, categoryStock, reorderBufferPct = 20) {
  return {
    _id: id,
    geo: { coordinates: [lng, lat] },
    capacity: { reorderBufferPct },
    categoryStock, // plain object form (as returned by a .lean() read)
  };
}

test("computeDeficit is the gap below the reorder buffer target, floored at 0", () => {
  // buffer target = 1000 * 20% = 200; current 50 -> deficit 150
  const a = area("t1", { lng: 77.6, lat: 12.9 }, { beverages: { maxUnits: 1000, currentUnits: 50 } });
  assert.equal(computeDeficit(a, "beverages"), 150);

  // current above target -> no deficit
  const b = area("t2", { lng: 77.6, lat: 12.9 }, { beverages: { maxUnits: 1000, currentUnits: 500 } });
  assert.equal(computeDeficit(b, "beverages"), 0);
});

test("computeSurplus is the amount above the reorder buffer target, floored at 0", () => {
  const a = area("s1", { lng: 77.6, lat: 12.9 }, { beverages: { maxUnits: 1000, currentUnits: 500 } });
  assert.equal(computeSurplus(a, "beverages"), 300); // 500 - 200

  const b = area("s2", { lng: 77.6, lat: 12.9 }, { beverages: { maxUnits: 1000, currentUnits: 100 } });
  assert.equal(computeSurplus(b, "beverages"), 0);
});

test("computeDeficit/computeSurplus treat an untracked category as zero stock", () => {
  const a = area("z1", { lng: 77.6, lat: 12.9 }, {});
  assert.equal(computeDeficit(a, "beverages"), 0);
  assert.equal(computeSurplus(a, "beverages"), 0);
});

test("findBestSource picks the closest viable surplus store", () => {
  const target = area("target", { lng: 77.60, lat: 12.90 }, { beverages: { maxUnits: 1000, currentUnits: 0 } });
  const near = area("near", { lng: 77.61, lat: 12.91 }, { beverages: { maxUnits: 1000, currentUnits: 900 } });
  const far = area("far", { lng: 78.60, lat: 13.90 }, { beverages: { maxUnits: 1000, currentUnits: 900 } });

  const match = findBestSource({
    targetArea: target,
    candidateAreas: [far, near],
    category: "beverages",
    deficit: 300,
    perishableRisk: "low",
  });

  assert.ok(match);
  assert.equal(match.sourceAreaId, "near");
  assert.equal(match.transferQty, 300); // min(deficit, surplus)
});

test("findBestSource returns null when no candidate has enough surplus", () => {
  const target = area("target", { lng: 77.60, lat: 12.90 }, { beverages: { maxUnits: 1000, currentUnits: 0 } });
  // surplus here is only 50, and 50 < deficit * 0.2 = 60, so it is not viable
  const weak = area("weak", { lng: 77.61, lat: 12.91 }, { beverages: { maxUnits: 1000, currentUnits: 250 } });

  const match = findBestSource({
    targetArea: target,
    candidateAreas: [weak],
    category: "beverages",
    deficit: 300,
    perishableRisk: "low",
  });

  assert.equal(match, null);
});

test("findBestSource never sources from the target area itself", () => {
  const target = area("target", { lng: 77.60, lat: 12.90 }, { beverages: { maxUnits: 1000, currentUnits: 900 } });
  const match = findBestSource({
    targetArea: target,
    candidateAreas: [target],
    category: "beverages",
    deficit: 300,
    perishableRisk: "low",
  });
  assert.equal(match, null);
});
