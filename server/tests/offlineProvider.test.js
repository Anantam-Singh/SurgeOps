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

const outlook = { planHours: 24, targetStock: 120, targetSales: 260, targetDeficitUnits: 140, hoursLeft: 6, chanceShort: 0.97, sourceName: "HSR", sourceStock: 1320, sourceSales: 158, salesSaved: 137, wasteAvoided: 0, distanceKm: 3.1, surge: false };

test("explains a planned transfer: when the shelf runs empty, who can spare it, what it saves", async () => {
  const { rationale, confidence } = await provider.generateRationale({ area: "Koramangala", category: "beverages", transferQty: 295, outlook });
  assert.match(rationale, /Koramangala has 120 units of beverages left and should sell about 260 in the next 24 hours, so it would run out in about 6 hours\./);
  assert.match(rationale, /HSR has 1320 and should sell about 158 itself, so it can send 295\./);
  assert.match(rationale, /save about 137 sales, for a trip of 3\.1 km/);
  assert.doesNotMatch(rationale, /waste|surge/);
  assert.equal(confidence, 0.97);
});

test("admits it when the sender may lose sales itself", async () => {
  const { rationale } = await provider.generateRationale({ area: "HSR", category: "snacks", transferQty: 46, outlook: { ...outlook, sourceName: "Jayanagar", sourceStock: 100, sourceSales: 60, salesSaved: 35, salesLost: 6 } });
  assert.match(rationale, /Sending 46 leaves it 54, which may cost it about 6 sales\. That should save about 35 sales in all/);
});

test("says to order more when no store can spare any", async () => {
  const { rationale } = await provider.generateRationale({ area: "HSR", category: "produce", transferQty: 0, outlook: { ...outlook, sourceName: null, targetStock: 0, surge: true } });
  assert.match(rationale, /HSR is out of produce and should sell about 260 in the next 24 hours during this surge\./);
  assert.match(rationale, /order about 140 units from your supplier/);
});
