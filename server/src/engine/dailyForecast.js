/**
 * dailyForecast.js
 * Units a store will sell of a category over a whole day, from complete past
 * days only.
 *
 * First a plain estimate: the store's recent level times how that weekday
 * usually sells. With two weeks of sales, a model taught on other shops
 * (ml/sharedModels.js) then corrects it for what the last days show. Chosen out
 * of 14 models on shops and weeks none of them had seen (eval/research/r9).
 * Weather, discounts and days off were tried as inputs and didn't help.
 */

const { daily: sharedModel, DAILY_FEATURES } = require("./ml/sharedModels");

const WEEK = 7;
const HALF_LIFE_DAYS = 14; // a day two weeks ago counts half as much as yesterday
const MODEL_DAYS = 2 * WEEK; // days of sales the model needs
const MIN_LEVEL = 3; // units a day; below this a multiple of the level says little
const MONDAY = 1;

const sum = (v) => v.reduce((a, b) => a + b, 0);
const mean = (v) => sum(v) / v.length;

/** For each of the 7 weekdays (by day index % 7): its sales against the week around it. */
function weekdayFactors(totals) {
  const n = totals.length;
  return Array.from({ length: WEEK }, (_, weekday) => {
    const ratios = [];
    for (let day = weekday; day < n; day += WEEK) {
      const from = Math.max(0, Math.min(day - 3, n - WEEK));
      const usual = mean(totals.slice(from, from + WEEK));
      if (usual > 0) ratios.push(totals[day] / usual);
    }
    return ratios.length ? mean(ratios) : 1;
  });
}

/** The shared model's inputs for one store and category, as eval/research/r9/daily.py rows() builds them. */
function modelInputs({ history, s, c, ahead, plain, weekend }) {
  const n = history.length;
  const last = (days, unitsOn) => mean(history.slice(n - days).map(unitsOn));
  const mine = (day) => day[s][c];
  const store = (day) => sum(day[s]);
  const network = (day) => sum(day.map((row) => row[c]));
  const level = Math.max(plain, MIN_LEVEL);
  const ratio = (days, unitsOn) => last(days, unitsOn) / Math.max(last(WEEK, unitsOn), MIN_LEVEL);
  const target = n - 1 + ahead;
  const inputs = {
    logB: Math.log(level),
    r1: ratio(1, mine),
    r3: ratio(3, mine),
    r7: last(WEEK, mine) / level,
    rw1: mine(history[target - WEEK]) / level,
    rw2: mine(history[target - 2 * WEEK]) / level,
    store1: ratio(1, store),
    net1: ratio(1, network),
    net3: ratio(3, network),
    weekend: weekend ? 1 : 0,
    ahead,
  };
  return { level, row: DAILY_FEATURES.map((name) => inputs[name]) };
}

/**
 * @param {number[][][]} history - units by [day][store][category]; consecutive
 *   complete days, oldest first
 * @param {number} ahead - 1 for the day after the last one in history, 2 for the next
 * @param {{firstWeekday?: number}} [options] - weekday of history[0], as Date.getDay()
 * @returns {(number|null)[][]} units by [store][category]; null until a store
 *   has a full week of sales
 */
function forecastDay(history, ahead = 1, { firstWeekday = MONDAY } = {}) {
  const n = history.length;
  const stores = history[0] ?? [];
  if (n < WEEK) return stores.map((row) => row.map(() => null));

  const target = (n - 1 + ahead) % WEEK;
  const weekend = [0, 6].includes((firstWeekday + target) % WEEK);
  const all = weekdayFactors(history.map((day) => sum(day.flat())));
  const byCategory = (stores[0] ?? []).map((_, c) => weekdayFactors(history.map((day) => sum(day.map((row) => row[c]))))[target]);

  return stores.map((row, s) => {
    const opened = history.findIndex((day) => sum(day[s]) > 0); // earlier days say nothing about it
    if (opened < 0 || n - opened < WEEK) return row.map(() => null);
    return row.map((_, c) => {
      let total = 0;
      let weights = 0;
      for (let day = opened; day < n; day++) {
        const weight = 0.5 ** ((n - 1 - day) / HALF_LIFE_DAYS);
        total += (weight * history[day][s][c]) / (all[day % WEEK] || 1);
        weights += weight;
      }
      const plain = (total / weights) * byCategory[c];
      if (plain === 0 || n - opened < MODEL_DAYS) return Math.round(plain);
      const { level, row: inputs } = modelInputs({ history, s, c, ahead, plain, weekend });
      return Math.round(Math.min(4, Math.max(0.2, sharedModel.predict([inputs])[0])) * level);
    });
  });
}

/**
 * How close these forecasts would have been on the latest days, each made only
 * from the days before it: 1 − total error ÷ total sales. null if there are
 * fewer than two weeks to learn from.
 */
function recentAccuracy(history, { days = WEEK, ahead = 1, minHistory = 2 * WEEK, firstWeekday } = {}) {
  let error = 0;
  let sold = 0;
  for (let day = Math.max(history.length - days, minHistory + ahead - 1); day < history.length; day++) {
    forecastDay(history.slice(0, day - ahead + 1), ahead, { firstWeekday }).forEach((row, s) =>
      row.forEach((units, c) => {
        if (units === null) return;
        error += Math.abs(units - history[day][s][c]);
        sold += history[day][s][c];
      })
    );
  }
  return sold > 0 ? 1 - error / sold : null;
}

module.exports = { forecastDay, recentAccuracy };
