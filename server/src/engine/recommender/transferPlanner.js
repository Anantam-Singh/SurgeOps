/**
 * transferPlanner.js
 * Which stores will run short in the next day, and which store should send them
 * stock. Pure: takes the readings of networkReader.js and the stock levels.
 *
 * Every possible sender is compared on what the move is worth: sales saved at
 * the store that runs short, minus sales the sender would lose itself, plus
 * fresh food that would otherwise be thrown away, minus the trip. Tested against
 * the nearest store, the fullest store and a trained chooser in eval/research/r11.
 */

const { expectedSales, shortage, transferWorth } = require("./stockOutlook");
const { haversineKm } = require("./transferRecommender");

const PLAN_HOURS = 24; // stock should last this long; when the next delivery comes isn't known
const FRESH_HOURS = 48; // how long fresh food is counted on to keep
const WASTE_COST = 0.7; // throwing a unit away costs this share of a lost sale
const TRIP_FIXED = 3; // a trip costs as much as this many sales...
const TRIP_PER_KM = 0.3; // ...and this many more for each km by road
const ROAD_FACTOR = 1.4; // road distance ÷ straight line
const MIN_SHORT_UNITS = 2;
const MIN_WORTH = 1;
const NEAREST_STORES = 5;
const SWITCH_GAIN = 1.1; // an open suggestion changes its sender only for one this much better

const keyOf = (id, category) => `${id}|${category}`;

/** Hours until the stock is expected to be gone, or null if it lasts the planning period. */
function hoursUntilEmpty(stock, usual, multiples) {
  if (stock <= 0) return 0;
  for (let h = 1; h <= PLAN_HOURS; h++) if (expectedSales(usual, multiples, h) >= stock) return h;
  return null;
}

/** What the planner needs to know of one store and category. */
function viewOf({ stock, reserve = 0, reading, fresh }) {
  const sales = (hours) => expectedSales(reading.usual, reading.multiples, hours);
  return { stock, reserve, cover: sales(PLAN_HOURS), keeps: fresh ? sales(FRESH_HOURS) : null, lumpiness: reading.lumpiness };
}

/**
 * @param {object} p
 * @param {object[]} p.stores { id, coordinates: [lng, lat], neighbors?: ids, group?: only stores of one group trade,
 *   shelves: { [category]: { stock, reserve } } } `reserve` is what the store won't send away
 * @param {Map<string, object>} p.readings keyOf(store, category) -> reading
 * @param {(category: string) => number} [p.freshShare] share of the category's products that spoil, 0-1
 * @param {Map<string, string|null>} [p.current] keyOf(target, category) -> sender of the open suggestion
 * @param {(targetId, category, sourceId) => boolean} [p.skip] combinations not to suggest
 * @returns {object[]} one plan per store and category that will run short, the largest shortage first
 */
function planTransfers({ stores, readings, freshShare = () => 0, current = new Map(), skip = () => false }) {
  const views = new Map();
  for (const store of stores) {
    for (const [category, shelf] of Object.entries(store.shelves)) {
      const reading = readings.get(keyOf(store.id, category));
      if (reading) views.set(keyOf(store.id, category), viewOf({ ...shelf, reading, fresh: freshShare(category) > 0 }));
    }
  }

  const short = [];
  for (const store of stores) {
    for (const category of Object.keys(store.shelves)) {
      const key = keyOf(store.id, category);
      const view = views.get(key);
      if (!view) continue;
      const out = shortage(view.stock, view.cover, view.lumpiness);
      // An open suggestion stays until the shortage is really gone, so it doesn't come and go.
      if (out.units >= (current.has(key) ? MIN_SHORT_UNITS / 2 : MIN_SHORT_UNITS)) short.push({ store, category, key, out });
    }
  }
  short.sort((a, b) => b.out.units - a.out.units);

  const plans = [];
  for (const { store, category, key, out } of short) {
    const target = views.get(key);
    const options = [];
    for (const { store: from, km } of sendersFor(store, stores)) {
      const source = views.get(keyOf(from.id, category));
      if (!source || skip(store.id, category, from.id)) continue;
      const roadKm = km * ROAD_FACTOR;
      const share = freshShare(category);
      const move = transferWorth(source, target, { wasteCost: WASTE_COST * share, tripCost: TRIP_FIXED + TRIP_PER_KM * roadKm });
      if (move.units > 0 && move.worth > MIN_WORTH) {
        options.push({ sourceId: from.id, distanceKm: km, sourceStock: source.stock, sourceSales: source.cover, ...move, wasteAvoided: move.wasteAvoided * share });
      }
    }
    options.sort((a, b) => b.worth - a.worth);
    const kept = options.find((o) => o.sourceId === current.get(key));
    const best = kept && options[0].worth < kept.worth * SWITCH_GAIN ? kept : options[0] ?? null;
    const reading = readings.get(key);
    plans.push({
      key,
      targetId: store.id,
      category,
      stock: target.stock,
      sales: target.cover,
      shortUnits: out.units,
      chance: out.chance,
      hoursLeft: hoursUntilEmpty(target.stock, reading.usual, reading.multiples),
      best,
      options,
    });
    // Later plans must not count on the same units again. Units on their way to
    // this store don't count either: nobody has approved them yet.
    if (best) views.get(keyOf(best.sourceId, category)).stock -= best.units;
  }
  return plans;
}

/** The store's own neighbours if it has any, or else the nearest stores it can trade with. */
function sendersFor(store, stores) {
  const others = stores
    .filter((s) => s.id !== store.id && s.group === store.group)
    .map((s) => ({ store: s, km: haversineKm(s.coordinates, store.coordinates) }))
    .sort((a, b) => a.km - b.km);
  const neighbours = others.filter((o) => store.neighbors?.includes(o.store.id));
  return neighbours.length ? neighbours : others.slice(0, NEAREST_STORES);
}

module.exports = { planTransfers, hoursUntilEmpty, keyOf, PLAN_HOURS, FRESH_HOURS, WASTE_COST };
