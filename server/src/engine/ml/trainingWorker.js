/**
 * trainingWorker.js
 * Runs the CPU-bound model fit off the main event loop. The parent
 * (demandForecastModel.js) does the async DB fetch and builds the compact
 * numeric training rows, then hands {X, y, weights, times} here; this worker trains the
 * ensemble and posts back the serialized model + feature importances, which the
 * parent loads. Keeping the fit out of the main thread means a retrain never
 * blocks incoming HTTP requests, however much history there is.
 */

const { parentPort } = require("worker_threads");
const { fitEnsemble } = require("./demandEnsemble");

parentPort.on("message", ({ X, y, weights, times }) => {
  try {
    const { modelJSON, featureImportances } = fitEnsemble(X, y, { weights, times });
    parentPort.postMessage({ ok: true, modelJSON, featureImportances });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: err.message });
  }
});
