/**
 * Which warehouse serves a place: the nearest one, if it is close enough.
 * Orders are checked against this again, whatever the browser says.
 */
const { DELIVERY_RADIUS_KM } = require("./config");

const EARTH_KM = 6371;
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

/** @returns {{ store, distanceKm, inRange } | null} null when there are no warehouses. */
function nearestWarehouse(stores, location, radiusKm = DELIVERY_RADIUS_KM) {
  let best = null;
  for (const store of stores) {
    const km = distanceKm(location, store.coordinates);
    if (!best || km < best.distanceKm) best = { store, distanceKm: km };
  }
  return best && { ...best, inRange: best.distanceKm <= radiusKm };
}

module.exports = { distanceKm, readLocation, nearestWarehouse };
