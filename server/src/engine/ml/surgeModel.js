/**
 * surgeModel.js
 * The trained surge model: is a store surging in a category right now, and how
 * many units will it sell over the next hours? Boosted trees, taught on 216
 * quick-delivery stores, US supermarket baskets and generated shops, all with
 * surges of known size added (eval/research/r11).
 */

const { HistGradientBoosting } = require("./gbm");
const { SURGE_INPUTS } = require("./surgeInputs");
const json = require("./surge-models.json");

if (json.inputs.join() !== SURGE_INPUTS.join()) {
  throw new Error("surge-models.json was taught on other inputs than surgeInputs.js has. Run eval/research/r11/final.py again.");
}

const SURGE_MODEL_VERSION = "surge_gbm_v1";
const HORIZONS = [3, 12, 24];
const now = HistGradientBoosting.load(json.now);
const ahead = Object.fromEntries(HORIZONS.map((h) => [h, HistGradientBoosting.load(json.ahead[h])]));
const AT = Object.fromEntries(["normalNow", "soldNow"].map((name) => [name, SURGE_INPUTS.indexOf(name)]));

// Sales an hour below which nothing is called a surge, whatever is normal.
const QUIET_UNITS = 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The chance needed for an alert. Lower when many units are at stake, because
 * those surges are the ones that empty a shelf. `strictness` moves both: a
 * store set to low sensitivity needs more certainty (config.surgeSensitivity).
 */
function chanceNeeded(inputs, strictness = 1) {
  const extra = inputs[AT.soldNow] - inputs[AT.normalNow];
  return clamp((extra >= json.bigUnits ? json.bigAt : json.alertAt) * strictness, 0.02, 0.95);
}

/**
 * @param {number[]} inputs from surgeInputs()
 * @returns {{ chance: number, needed: number, surging: boolean, sure: boolean }}
 *   `sure`: certain enough to act on prices, not only on stock
 */
function readSurge(inputs, { strictness = 1 } = {}) {
  const [chance] = now.predict([inputs]);
  const needed = chanceNeeded(inputs, strictness);
  // A surge means selling well over the usual, whatever else the model saw.
  const above = inputs[AT.soldNow] > Math.max(inputs[AT.normalNow], QUIET_UNITS);
  return { chance, needed, surging: above && chance >= needed, sure: above && chance >= json.sureAt };
}

/** Units to expect over the next 3, 12 and 24 hours, as a multiple of what is usual for them. */
function multiplesAhead(inputs) {
  return Object.fromEntries(HORIZONS.map((h) => [h, clamp(ahead[h].predict([inputs])[0], 0.2, 8)]));
}

module.exports = { readSurge, multiplesAhead, chanceNeeded, HORIZONS, SURGE_MODEL_VERSION };
