/**
 * sharedModels.js
 * Two models taught on 216 quick-delivery stores in China and US supermarket
 * baskets (eval/research/r9), shipped as a file. They know how shops behave in
 * general; SurgeOps still learns each network's own habits from its own orders.
 */

const { HistGradientBoosting } = require("./gbm");
const { FEATURE_NAMES } = require("./features");
const json = require("./shared-models.json");

if (json.hourly.features.join() !== FEATURE_NAMES.join()) {
  throw new Error("shared-models.json was taught on other inputs than features.js has. Run eval/research/r9/train_shared.py again.");
}

module.exports = {
  daily: HistGradientBoosting.load(json.daily),
  DAILY_FEATURES: json.daily.features,
  hourly: { median: HistGradientBoosting.load(json.hourly.median), mean: HistGradientBoosting.load(json.hourly.mean) },
};
