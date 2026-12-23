/**
 * Turns a point on the map into an address, and a search into points, with
 * OpenStreetMap's Nominatim (or any server that answers the same way).
 *
 * The public server's rules shape this file: at most one request a second from
 * the whole shop, results cached, a User-Agent naming the app, and only when a
 * shopper asks, never while they type. A busy shop needs its own server or a paid
 * provider: https://operations.osmfoundation.org/policies/nominatim/
 */
const { GEOCODER_URL } = require("./config");

const GAP_MS = 1100;
const MAX_WAITING = 5;
const CACHE_SIZE = 2000;

const cache = new Map();
let waiting = 0;
let turn = Promise.resolve();
let lastAt = 0;

/** The parts a rider needs, without the state and country. */
function formatPlace({ address = {}, display_name: full = "" }) {
  const a = address;
  const road = [a.house_number, a.road ?? a.pedestrian ?? a.footway].filter(Boolean).join(" ");
  const parts = [a.building ?? a.amenity ?? a.shop, road, a.neighbourhood ?? a.quarter, a.suburb ?? a.village ?? a.town, a.city ?? a.county];
  const text = [...new Set(parts.filter(Boolean))].join(", ");
  if (!text) return full;
  return a.postcode ? `${text} ${a.postcode}` : text;
}

/** One request at a time, a second apart. Gives up rather than making a long queue. */
async function ask(path, params) {
  if (!GEOCODER_URL) return null;
  const url = `${GEOCODER_URL}${path}?${new URLSearchParams({ format: "jsonv2", addressdetails: "1", ...params })}`;
  if (cache.has(url)) return cache.get(url);
  if (waiting >= MAX_WAITING) return null;

  waiting += 1;
  const mine = turn.then(async () => {
    const pause = lastAt + GAP_MS - Date.now();
    if (pause > 0) await new Promise((r) => setTimeout(r, pause));
    lastAt = Date.now();
    const res = await fetch(url, {
      headers: { "User-Agent": "Jhatpat-shop/1.0", "Accept-Language": "en" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
  });
  turn = mine.catch(() => {});
  try {
    const result = await mine;
    cache.set(url, result);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return result;
  } catch (err) {
    console.warn(`Address lookup: ${err.message}`);
    return null;
  } finally {
    waiting -= 1;
  }
}

/** The address at a point, or null. Rounded to about 10 m, which also makes the cache work. */
async function addressAt([lng, lat]) {
  const found = await ask("/reverse", { lat: lat.toFixed(4), lon: lng.toFixed(4), zoom: "18" });
  return found && !found.error ? formatPlace(found) : null;
}

/** Up to five places, the ones around `near` first. null if the lookup isn't working. */
async function findPlaces(query, near) {
  const box = near && { viewbox: [near[0] - 0.4, near[1] + 0.4, near[0] + 0.4, near[1] - 0.4].map((n) => n.toFixed(2)).join(",") };
  const found = await ask("/search", { q: query, limit: "5", countrycodes: "in", ...box });
  return found && found.map((f) => ({ label: f.name || formatPlace(f), detail: formatPlace(f), location: [Number(f.lon), Number(f.lat)] }));
}

module.exports = { addressAt, findPlaces, formatPlace };
