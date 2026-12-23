/**
 * surgeInputs.js
 * What the surge model looks at. Pure, and used both to teach the model
 * (eval/research/r11) and to run it live, so the two cannot drift apart.
 *
 * Time is counted in whole hours back from "now": hour 0 is the last 60
 * minutes, hour 1 the 60 before, and -1, -2, -3 are the three hours to come.
 */

const { robustLevel, LEVEL_TRIM_Z } = require("./features");

const DAYS = 14;
const AHEAD = 3;
const RECENT = 3; // the newest hours, kept out of what counts as normal
const LEVEL_HOURS = 7 * 24;
const HABIT_WEIGHT = 4; // days of its own history a store needs before its own hourly habit outweighs the shared pattern
const HISTORY_HOURS = DAYS * 24 + RECENT;

// The hour of day is left out on purpose: the model would learn when surges were
// added to its training data, and miss a rush at night.
const SURGE_INPUTS = [
  "normalNow", "soldNow", "ratioNow", "ratio1", "ratio2", "ratio3h",
  "zNow", "z1", "z2h", "z3h", "run",
  "normalSoon", "normalNext", "lumpiness", "knownDays",
  "yesterday", "lastWeek", "today",
  "storeZ", "storeRatio", "networkZ", "networkRatio",
  "festivalNow", "festivalSoon", "weather",
];

/**
 * What is normal for one category at one store.
 * @param {object} s
 * @param {ArrayLike<number>} s.units units sold, [0] = the last hour
 * @param {number} s.known how many hours of history there are
 * @param {(k: number) => number} s.hourOf hour of day (0-23) of hour k
 * @param {(k: number) => boolean} s.weekendAt
 * @param {(k: number) => number} s.festivalAt expected lift from the calendar, 1 = none
 * @param {number[]} s.shares each hour's share of a day, pooled over all stores
 * @param {number} s.weekendFactor weekend sales ÷ weekday sales
 */
function normalFor({ units, known, hourOf, weekendAt, festivalAt, shares, weekendFactor = 1 }) {
  const dayType = (k) => (weekendAt(k) ? weekendFactor : 1);
  const plain = (k) => units[k] / dayType(k) / festivalAt(k); // as on an ordinary weekday
  const last = Math.min(known, HISTORY_HOURS);

  const sold = [];
  const expected = [];
  for (let k = RECENT; k < Math.min(last, LEVEL_HOURS + RECENT); k++) {
    sold.push(plain(k));
    expected.push(shares[hourOf(k)]);
  }
  const level = sold.length ? robustLevel(sold, expected, LEVEL_TRIM_Z) ?? 0 : 0;
  const cap = (value, usual) => Math.min(value, usual + LEVEL_TRIM_Z * Math.sqrt(usual) + 1);

  // How much more uneven than pure chance this store's hours are (1 = pure chance).
  let spread = 0;
  let total = 0;
  for (let k = RECENT; k < last; k++) {
    const usual = level * shares[hourOf(k)];
    spread += (cap(plain(k), usual) - usual) ** 2;
    total += usual;
  }
  const lumpiness = total > 0 ? Math.min(10, Math.max(0.5, spread / total)) : 1;

  /** Usual units in hour k: the shared daily pattern, moved towards the store's own habit at that hour. */
  const at = (k) => {
    const usual = level * shares[hourOf(k)];
    let sum = HABIT_WEIGHT * usual;
    let n = HABIT_WEIGHT;
    for (let d = 1; d <= DAYS; d++) {
      const j = k + d * 24;
      if (j < RECENT || j >= last) continue;
      sum += cap(plain(j), usual);
      n++;
    }
    return (sum / n) * dayType(k);
  };
  return { units, known, lumpiness, at, now: [at(0), at(1), at(2)] };
}

const z = (sold, normal, lumpiness) => (sold - normal) / Math.sqrt(lumpiness * Math.max(normal, 0.5));
const ratio = (sold, normal) => (sold + 1) / (normal + 1);

/** The same reading over several series at once: a whole store, or one category in all other stores. */
function together(list) {
  let sold = 0, normal = 0, variance = 0;
  for (const n of list) {
    sold += n.units[0];
    normal += n.now[0];
    variance += n.lumpiness * Math.max(n.now[0], 0.5);
  }
  return list.length ? [(sold - normal) / Math.sqrt(variance), ratio(sold, normal)] : [0, 1];
}

/**
 * @param {object} p
 * @param {object} p.normal normalFor() of this store and category
 * @param {object[]} p.store normalFor() of the store's other categories
 * @param {object[]} p.network normalFor() of this category in the other stores
 * @returns {number[]} in the order of SURGE_INPUTS
 */
function surgeInputs({ normal, store = [], network = [], hourOf, festivalAt, weather = 1 }) {
  const { units: u, now: n, lumpiness, known, at } = normal;
  const soon = [];
  for (let k = -1; k >= -AHEAD; k--) soon.push(at(k));
  const sum = (v) => v.reduce((a, b) => a + b, 0);

  let run = 0;
  while (run < 3 && u[run] >= 1.5 * n[run] && u[run] >= n[run] + 1) run++;

  // The rest of today so far, before the three newest hours.
  let soldToday = 0;
  let usualToday = 0;
  for (let k = RECENT; k <= hourOf(0) && k < Math.min(known, 24); k++) {
    soldToday += u[k];
    usualToday += at(k);
  }
  // The same three coming hours on an earlier day, against what is usual for them now.
  const back = (d) => {
    const from = d * 24 - AHEAD;
    if (from < 0 || d * 24 > known) return 1;
    return ratio(u[from] + u[from + 1] + u[from + 2], sum(soon));
  };
  const [storeZ, storeRatio] = together(store);
  const [networkZ, networkRatio] = together(network);

  return [
    n[0], u[0], ratio(u[0], n[0]), ratio(u[1], n[1]), ratio(u[2], n[2]), ratio(u[0] + u[1] + u[2], sum(n)),
    z(u[0], n[0], lumpiness), z(u[1], n[1], lumpiness), z(u[0] + u[1], n[0] + n[1], lumpiness), z(u[0] + u[1] + u[2], sum(n), lumpiness), run,
    sum(soon), soon[0], lumpiness, Math.min(DAYS, known / 24),
    back(1), back(7), ratio(soldToday, usualToday),
    storeZ, storeRatio, networkZ, networkRatio,
    festivalAt(0), Math.max(festivalAt(-1), festivalAt(-2), festivalAt(-3)), weather,
  ];
}

module.exports = { SURGE_INPUTS, HISTORY_HOURS, AHEAD, normalFor, surgeInputs };
