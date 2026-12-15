const test = require("node:test");
const assert = require("node:assert/strict");

const OfflineProvider = require("../src/ai/offlineProvider");

const provider = new OfflineProvider();

test("mentions the ML forecast, its confidence, and the transfer when all are present", async () => {
  const { rationale, confidence } = await provider.generateRationale({
    area: "Koramangala",
    category: "beverages",
    transferQty: 120,
    reorderBufferPct: 15,
    source: { area: "Indiranagar", surplusUnits: 300, distanceKm: 4.2 },
    targetDeficitUnits: 120,
    mlForecast: {
      predictedDemandNextWindow: 200,
      confidence: 0.82,
      // recommendation.service passes drivers already in plain words.
      topDrivers: ["usual demand at this hour", "recent order velocity", "the hour of day"],
    },
  });

  assert.match(rationale, /200 units of beverages demand in Koramangala/);
  assert.match(rationale, /82% confidence the actual lands within ±20% or 2 units/);
  assert.match(rationale, /transfer of 120 units from Indiranagar/);
  assert.match(rationale, /driven mainly by usual demand at this hour, recent order velocity and the hour of day/);
  assert.equal(confidence, 0.82);
});

test("flags manual procurement when no transfer is possible", async () => {
  const { rationale, confidence } = await provider.generateRationale({
    area: "Whitefield",
    category: "snacks",
    transferQty: 0,
    reorderBufferPct: 15,
    targetDeficitUnits: 80,
  });

  assert.match(rationale, /No fulfillment center currently has enough surplus/);
  assert.match(rationale, /80-unit gap/);
  assert.equal(confidence, 0.6); // default when no ML forecast
});

test("always returns a non-empty rationale string and never rejects", async () => {
  const { rationale } = await provider.generateRationale({
    area: "HSR",
    category: "essentials",
    transferQty: 0,
    reorderBufferPct: 15,
    targetDeficitUnits: 0,
  });
  assert.equal(typeof rationale, "string");
  assert.ok(rationale.length > 0);
});
