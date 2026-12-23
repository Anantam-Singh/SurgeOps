/**
 * network.service.js
 * Loads what the surge model needs about all stores of an account and reads
 * them together (engine/ml/networkReader.js).
 */

const areaRepository = require("../areas/area.repository");
const orderRepository = require("../orders/order.repository");
const festivalRepository = require("../events/festival.repository");
const demandForecastModel = require("../../engine/ml/demandForecastModel");
const { deriveWeatherImpact } = require("../../engine/enrichers/weatherEnricher");
const { readNetwork, keyOf, HISTORY_HOURS } = require("../../engine/ml/networkReader");

const NO_HISTORY = Object.freeze([]);

/**
 * @returns {Promise<{ now: Date, areas: object[], readings: Map, categories: Map }>}
 *   readings: "area|category" -> reading, missing where the store is too new
 *   for the model; categories: area id -> what it sold lately
 */
async function readStores(ownerId, { now = new Date() } = {}) {
  const areas = await areaRepository.findAll({ ownerId });
  const stores = areas.map((a) => ({ id: a._id.toString(), city: a.city, area: a }));
  const cities = [...new Set(stores.map((s) => s.city))];
  const [rows, festivalLists] = await Promise.all([
    orderRepository.hourlyUnits(stores.map((s) => s.id), now, HISTORY_HOURS),
    Promise.all(cities.map((city) => festivalRepository.findAll({ city }))),
  ]);
  const festivals = new Map(cities.map((city, i) => [city, festivalLists[i]]));

  const units = new Map();
  const known = new Map();
  const categories = new Map();
  for (const { areaId, category, hour, units: sold } of rows) {
    if (hour < 0 || hour >= HISTORY_HOURS) continue;
    const key = keyOf(areaId, category);
    if (!units.has(key)) units.set(key, new Float64Array(HISTORY_HOURS));
    units.get(key)[hour] += sold;
    known.set(areaId, Math.max(known.get(areaId) ?? 0, hour + 1));
    if (!categories.has(areaId)) categories.set(areaId, new Set());
    categories.get(areaId).add(category);
  }
  // Sales on the first day looked at mean the store is older than that.
  for (const [id, hours] of known) if (hours > HISTORY_HOURS - 24) known.set(id, HISTORY_HOURS);

  const readings = readNetwork({
    stores,
    units,
    known,
    now,
    profile: demandForecastModel.getProfile(),
    festivalAt: (store, category, at) => demandForecastModel.festivalMultiplierAt(festivals.get(store.city) ?? NO_HISTORY, category, at),
    weatherFor: (store, category) => {
      const impact = deriveWeatherImpact(store.area.metadata?.enrichment?.weather);
      return impact?.category === category ? impact.multiplier : 1;
    },
  });
  return { now, areas, readings, categories };
}

module.exports = { readStores, keyOf };
