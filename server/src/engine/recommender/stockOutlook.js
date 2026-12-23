/**
 * stockOutlook.js
 * How likely a store is to run out of a category, and which store should help.
 * Pure arithmetic on forecasts: no database, so the research can replay it.
 *
 * Every unit is judged by its chance of being useful. The first unit sent to a
 * store that is nearly empty will almost surely be sold; the twentieth may not
 * be. The sending store is judged the same way: a unit it would have sold
 * itself costs a sale, and a fresh unit it would have thrown away is a gain.
 */

const SPREAD = 0.3; // how far a day's forecast is typically off, beyond chance
const MAX_UNITS = 5000; // only bounds the loops; a real move stops long before, when units are no longer worth carrying

/** Chance that sales reach at least `units`, from their mean and variance (log-normal, a good fit for uneven sales). */
function chanceAtLeast(units, mean, variance) {
  if (units <= 0) return 1;
  if (!(mean > 0)) return 0;
  const s2 = Math.log(1 + variance / (mean * mean));
  const x = (Math.log(units - 0.5 > 0 ? units - 0.5 : 0.25) - Math.log(mean) + s2 / 2) / Math.sqrt(s2);
  return 1 - normalCdf(x);
}

function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = 0.3989422804 * Math.exp((-x * x) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - tail : tail;
}

const varianceOf = (mean, lumpiness) => lumpiness * mean + (SPREAD * mean) ** 2;

/**
 * Expected sales over the coming hours: what is usual for each hour, moved by the
 * surge model's multiples for the next 3, 12 and 24 hours.
 * @param {number[]} usual units an hour, the coming hour first
 */
function expectedSales(usual, multiples, hours = usual.length) {
  const upTo = (n) => usual.slice(0, n).reduce((a, b) => a + b, 0);
  const totals = [[0, 0], ...[3, 12, 24].map((h) => [h, upTo(h) * (multiples?.[h] ?? 1)])];
  for (let i = 1; i < totals.length; i++) totals[i][1] = Math.max(totals[i][1], totals[i - 1][1]);
  if (hours >= 24) return totals[3][1] + (hours > 24 ? ((hours - 24) / 24) * upTo(24) : 0);
  const i = totals.findIndex(([h]) => h >= hours);
  const [h0, t0] = totals[Math.max(0, i - 1)];
  const [h1, t1] = totals[i];
  const within = upTo(h1) - upTo(h0);
  return t0 + (within > 0 ? ((upTo(hours) - upTo(h0)) / within) * (t1 - t0) : 0);
}

/** Units the store is expected to be short of, and its chance of running out. */
function shortage(stock, mean, lumpiness) {
  const variance = varianceOf(mean, lumpiness);
  let units = 0;
  for (let k = Math.floor(stock) + 1; k <= stock + MAX_UNITS; k++) {
    const p = chanceAtLeast(k, mean, variance);
    units += p;
    if (p < 0.005) break;
  }
  return { units, chance: chanceAtLeast(Math.floor(stock) + 1, mean, variance) };
}

/**
 * What moving stock from one store to another is worth, unit by unit.
 * A store: { stock, reserve: units it won't send, cover: expected sales until its next
 * delivery, keeps: expected sales before its stock spoils (null if it doesn't spoil), lumpiness }.
 * @returns {{ units, worth, saved, lost, wasteAvoided }} worth is in units sold
 */
function transferWorth(source, target, { wasteCost = 0.7, tripCost = 0 }) {
  const vs = varianceOf(source.cover, source.lumpiness);
  const vt = varianceOf(target.cover, target.lumpiness);
  const spoils = source.keeps !== null && source.keeps !== undefined;
  const vsk = spoils ? varianceOf(source.keeps, source.lumpiness) : 0;
  const vtk = spoils ? varianceOf(target.keeps, target.lumpiness) : 0;
  const stock = Math.floor(source.stock);
  const most = Math.min(stock - Math.ceil(source.reserve ?? 0), MAX_UNITS);
  let units = 0, saved = 0, lost = 0, wasteAvoided = 0;
  for (let k = 1; k <= most; k++) {
    const sells = chanceAtLeast(Math.floor(target.stock) + k, target.cover, vt);
    const missed = chanceAtLeast(stock - k + 1, source.cover, vs);
    const waste = spoils
      ? (1 - chanceAtLeast(stock - k + 1, source.keeps, vsk)) - (1 - chanceAtLeast(Math.floor(target.stock) + k, target.keeps, vtk))
      : 0;
    if (sells - missed + wasteCost * waste <= 0.05) break; // no longer worth carrying
    units = k;
    saved += sells;
    lost += missed;
    wasteAvoided += waste;
  }
  return { units, saved, lost, wasteAvoided, worth: units ? saved - lost + wasteCost * wasteAvoided - tripCost : 0 };
}

module.exports = { chanceAtLeast, expectedSales, shortage, transferWorth, varianceOf, SPREAD };
