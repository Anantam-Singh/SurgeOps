/**
 * occasions.js
 * Festivals, holidays and cricket matches, and how much more shops sell on the
 * three days before and on the day.
 *
 * data/occasions.json is the calendar: Karnataka's holidays and India's home
 * T20s and ODIs. Add your own dates there. data/occasion-effects.json is a
 * STARTING ESTIMATE: the effects were measured around US occasions in 2017
 * (Christmas for feasts, the Super Bowl for matches) because no open data
 * covers Indian ones. See eval/research/r9/occasions.py.
 */

const CALENDAR = require("../../data/occasions.json");
const EFFECTS = require("../../data/occasion-effects.json");

const DAYS_BEFORE = 3;
const dayNumber = (key) => Date.parse(`${key}T00:00:00Z`) / (24 * 60 * 60 * 1000);

/** What happens on a day ("2027-01-15") or in the three days after it, soonest first. */
function occasionsNear(day, calendar = CALENDAR) {
  return calendar
    .map(({ date, name, kind }) => ({ name, kind, daysUntil: dayNumber(date) - dayNumber(day) }))
    .filter(({ daysUntil }) => daysUntil >= 0 && daysUntil <= DAYS_BEFORE)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}

/** What to multiply a category's forecast by: the strongest effect, not all of them together. 1 when nothing is near. */
function occasionEffect(occasions, category) {
  const effects = occasions.map(({ kind, daysUntil }) => EFFECTS[kind]?.[daysUntil]?.[category] ?? 1);
  return effects.length ? Math.max(...effects) : 1;
}

module.exports = { occasionsNear, occasionEffect };
