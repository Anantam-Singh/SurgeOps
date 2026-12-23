/**
 * Which warehouse serves a place: the nearest one, if it is close enough.
 * Orders are checked against this again, whatever the browser says.
 */
const { DELIVERY_RADIUS_KM, PACKING_MINUTES, RIDER_KMH } = require("./config");

const EARTH_KM = 6371;
const ROAD_FACTOR = 1.4; // city roads are about this much longer than a straight line
const rad = (degrees) => (degrees * Math.PI) / 180;

/** Straight-line distance between two [lng, lat] points. */
function distanceKm([lngA, latA], [lngB, latB]) {
  const h =
    Math.sin(rad(latB - latA) / 2) ** 2 + Math.cos(rad(latA)) * Math.cos(rad(latB)) * Math.sin(rad(lngB - lngA) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

/** [lng, lat] as numbers, or null if it isn't a place on earth. */
function readLocation(value) {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [lng, lat] = value;
  const ok = Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
  return ok ? [lng, lat] : null;
}

/** A rough delivery time: packing plus the ride. No traffic, no queue. */
const etaMinutes = (km) => Math.ceil(PACKING_MINUTES + ((km * ROAD_FACTOR) / RIDER_KMH) * 60);

/** @returns {{ store, distanceKm, inRange, etaMinutes } | null} null when there are no warehouses. */
function nearestWarehouse(stores, location, radiusKm = DELIVERY_RADIUS_KM) {
  let best = null;
  for (const store of stores) {
    const km = distanceKm(location, store.coordinates);
    if (!best || km < best.distanceKm) best = { store, distanceKm: km };
  }
  return best && { ...best, inRange: best.distanceKm <= radiusKm, etaMinutes: etaMinutes(best.distanceKm) };
}

module.exports = { distanceKm, etaMinutes, readLocation, nearestWarehouse };
