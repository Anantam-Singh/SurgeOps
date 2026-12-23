/**
 * networkReader.js
 * Reads all stores of an account at one moment: what is normal for each store
 * and category, whether it is surging, and what it will sell next. Pure, so the
 * live service and the offline evaluation (eval/detectorEval.js) run the same code.
 *
 * All stores are read together because the model compares them: a rise in one
 * store means something else than the same rise in every store.
 */

const { HISTORY_HOURS, normalFor, surgeInputs } = require("./surgeInputs");
const { readSurge, multiplesAhead } = require("./surgeModel");
const { isWeekend } = require("../velocity");

const HOUR = 60 * 60 * 1000;
// With less history the rule in detectors/ruleBasedDetector.js decides. From the
// fifth day on the model is as good or better (benchmark, nine worlds).
const MIN_KNOWN_HOURS = 5 * 24;
const USUAL_HOURS = 24;

const keyOf = (areaId, category) => `${areaId}|${category}`;

/** Hourly shares for hours that start at `minutes` past: part of one clock hour, part of the next. */
function sharesFrom(shares, minutes) {
  const part = minutes / 60;
  return shares.map((s, h) => (1 - part) * s + part * shares[(h + 1) % 24]);
}

/**
 * @param {object} p
 * @param {{ id: string, city: string }[]} p.stores
 * @param {Map<string, ArrayLike<number>>} p.units keyOf(store, category) -> units an hour, [0] = the last 60 minutes
 * @param {Map<string, number>} p.known store id -> hours since its first order
 * @param {Date} p.now
 * @param {{ hourShares: object, weekendFactorsByArea: object }} p.profile demandForecastModel.getProfile()
 * @param {(store, category, at: Date) => number} [p.festivalAt] expected lift from the calendar, 1 = none
 * @param {(store, category) => number} [p.weatherFor] expected lift from the weather now, 1 = none
 * @returns {Map<string, object>} keyOf(store, category) -> reading; none where there's too little history
 */
function readNetwork({ stores, units, known, now, profile, festivalAt = () => 1, weatherFor = () => 1 }) {
  const categories = Object.keys(profile?.hourShares ?? {});
  const startOf = (k) => new Date(now.getTime() - (k + 1) * HOUR);
  const middleOf = (k) => new Date(now.getTime() - k * HOUR - HOUR / 2);
  const memo = (f) => {
    const seen = new Map();
    return (k) => {
      if (!seen.has(k)) seen.set(k, f(k));
      return seen.get(k);
    };
  };
  const hourOf = memo((k) => startOf(k).getHours());
  const weekendAt = memo((k) => isWeekend(middleOf(k)));
  const minutes = startOf(0).getMinutes() + startOf(0).getSeconds() / 60;
  const shares = Object.fromEntries(categories.map((c) => [c, sharesFrom(profile.hourShares[c], minutes)]));

  const series = [];
  for (const store of stores) {
    const hours = known.get(store.id) ?? 0;
    if (hours < MIN_KNOWN_HOURS) continue;
    for (const category of categories) {
      const sold = units.get(keyOf(store.id, category));
      // A category first sold today has no normal yet.
      if (!sold || !Array.prototype.some.call(sold, (u, k) => k >= 24 && u > 0)) continue;
      const festival = memo((k) => festivalAt(store, category, middleOf(k)));
      const normal = normalFor({
        units: sold, known: hours, hourOf, weekendAt, festivalAt: festival, shares: shares[category],
        weekendFactor: profile.weekendFactorsByArea?.[store.id]?.[category] ?? 1,
      });
      series.push({ store, category, festival, normal });
    }
  }

  const readings = new Map();
  for (const s of series) {
    const inputs = surgeInputs({
      normal: s.normal,
      store: series.filter((o) => o !== s && o.store === s.store).map((o) => o.normal),
      network: series.filter((o) => o !== s && o.category === s.category).map((o) => o.normal),
      hourOf,
      festivalAt: s.festival,
      weather: weatherFor(s.store, s.category),
    });
    readings.set(keyOf(s.store.id, s.category), {
      inputs,
      sold: s.normal.units[0],
      normal: s.normal.now[0],
      lumpiness: s.normal.lumpiness,
      usual: Array.from({ length: USUAL_HOURS }, (_, i) => s.normal.at(-1 - i)), // the coming hours, the next one first
      multiples: multiplesAhead(inputs),
      ...readSurge(inputs),
    });
  }
  return readings;
}

module.exports = { readNetwork, keyOf, sharesFrom, HISTORY_HOURS, MIN_KNOWN_HOURS };
