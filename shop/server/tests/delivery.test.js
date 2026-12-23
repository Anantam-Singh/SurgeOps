const test = require("node:test");
const assert = require("node:assert/strict");
const { distanceKm, etaMinutes, nearestWarehouse, readLocation } = require("../src/delivery");
const { formatPlace } = require("../src/places");

const HSR = { id: "hsr", coordinates: [77.6412, 12.9121] };
const KRM = { id: "krm", coordinates: [77.6245, 12.9352] };
const north = (km) => [HSR.coordinates[0], HSR.coordinates[1] - km / 111.195]; // away from KRM

test("distance matches known places", () => {
  // Bengaluru to Delhi is about 1,740 km in a straight line.
  assert.ok(Math.abs(distanceKm([77.5946, 12.9716], [77.209, 28.6139]) - 1740) < 10);
  assert.equal(distanceKm(HSR.coordinates, HSR.coordinates), 0);
});

test("the nearest warehouse serves the order", () => {
  assert.equal(nearestWarehouse([KRM, HSR], [77.64, 12.913]).store.id, "hsr");
  assert.equal(nearestWarehouse([HSR, KRM], [77.625, 12.934]).store.id, "krm");
});

test("service stops at 5 km", () => {
  assert.equal(nearestWarehouse([KRM, HSR], north(4.99), 5).inRange, true);
  assert.equal(nearestWarehouse([KRM, HSR], north(5.01), 5).inRange, false);
  assert.equal(nearestWarehouse([], north(1), 5), null);
});

test("the delivery time grows with the distance", () => {
  assert.equal(etaMinutes(0), 5); // packing alone
  assert.equal(etaMinutes(1), 10); // 1.4 km of road at 20 km/h is 4.2 minutes
  assert.equal(etaMinutes(5), 26);
  assert.equal(nearestWarehouse([KRM, HSR], north(5), 5).etaMinutes, 26);
});

test("only real places count as a location", () => {
  assert.deepEqual(readLocation([77.6, 12.9]), [77.6, 12.9]);
  for (const bad of [undefined, null, "77.6,12.9", [77.6], [77.6, 95], [NaN, 12], ["77.6", "12.9"], { 0: 77.6, 1: 12.9, length: 2 }]) {
    assert.equal(readLocation(bad), null);
  }
});

test("an address keeps what a rider needs", () => {
  const address = { road: "27th Main Road", neighbourhood: "Sector 1", suburb: "HSR Layout", city: "Bengaluru", state: "Karnataka", postcode: "560102", country: "India" };
  assert.equal(formatPlace({ address }), "27th Main Road, Sector 1, HSR Layout, Bengaluru 560102");
  assert.equal(formatPlace({ address: {}, display_name: "Somewhere" }), "Somewhere");
});
