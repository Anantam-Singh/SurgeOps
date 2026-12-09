/**
 * trainingWorker.js
 * Runs the CPU-bound random-forest fit off the main event loop. The parent
 * (demandForecastModel.js) does the async DB fetch and builds the compact
 * numeric training rows, then hands {X, y, options} here; this worker trains and
 * posts back a serialized model + feature importances, which the parent loads.
 * Keeping model.train() out of the main thread means a retrain never blocks
 * incoming HTTP requests, regardless of how large the row cap grows.
 */

const { parentPort } = require("worker_threads");
const { RandomForestRegression } = require("ml-random-forest");

parentPort.on("message", ({ X, y, options }) => {
  try {
    const model = new RandomForestRegression(options);
    model.train(X, y);
    parentPort.postMessage({
      ok: true,
      modelJSON: model.toJSON(),
      featureImportances: model.featureImportance(),
    });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: err.message });
  }
});
