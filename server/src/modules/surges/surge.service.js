const surgeRepository = require("./surge.repository");
const orderRepository = require("../orders/order.repository");
const areaRepository = require("../areas/area.repository");
const areaService = require("../areas/area.service");
const hooks = require("../../middleware/hooks/registry");
const { detectSurge } = require("../../engine/detectors/ruleBasedDetector");
const { getActiveConfig } = require("../../config/thresholds");

const BASELINE_LOOKBACK_DAYS = 5;

function uniqueCategories(items) {
  return [...new Set(items.map((i) => i.category))];
}

async function fetchRelevantOrders(areaId, windowMinutes) {
  const lookbackMs = BASELINE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000 + windowMinutes * 60 * 1000;
  const from = new Date(Date.now() - lookbackMs);
  return orderRepository.findAll({ areaId, from: from.toISOString() });
}

async function detectForAreaCategories(area, categories, windowMinutes, preFetchedOrders) {
  const orders = preFetchedOrders || (await fetchRelevantOrders(area._id.toString(), windowMinutes));
  const createdAlerts = [];

  for (const category of categories) {
    try {
      const result = await detectSurge({ orders, area, category, windowMinutes });
      if (!result.surgeDetected) {
        // Demand has subsided since a prior alert opened — close it out so the
        // UI stops showing a stale "critical" badge for activity that's no
        // longer happening.
        await surgeRepository.resolveOpenAlert(area._id, category, null);
        continue;
      }

      const existing = await surgeRepository.findOpenAlert(area._id, category, null);
      if (existing) continue;

      const alert = await surgeRepository.create({
        areaId: area._id,
        category,
        sku: null,
        baselineDemand: result.baselineDemand,
        currentDemand: result.currentDemand,
        surgePercentage: Math.round(result.surgePercentage * 100) / 100,
        thresholdUsed: result.thresholdUsed,
        windowMinutes: result.windowMinutes,
        severity: result.severity,
        status: "open",
        detectorStrategy: result.detectorStrategy,
        detectedAt: new Date(),
      });
      createdAlerts.push(alert);

      // Fire-and-forget-safe (hooks.run never throws): lets the recommendations
      // module auto-generate a recommendation without this module knowing it exists.
      await hooks.run("post", "surge.detected", { alert });
    } catch (err) {
      if (err.code !== "INSUFFICIENT_BASELINE") {
        console.error(`Surge detection failed for area ${area._id} / ${category}:`, err);
      }
    }
  }

  return createdAlerts;
}

async function runDetectionForOrder(order) {
  const area = await areaRepository.findById(order.areaId);
  if (!area) return;

  const cfg = await getActiveConfig();
  const windowMinutes = cfg.defaults?.windowMinutes ?? 60;
  const categories = uniqueCategories(order.items);

  await detectForAreaCategories(area, categories, windowMinutes);
}

async function runManualDetection({ areaId, windowMinutes }, ownerId) {
  const cfg = await getActiveConfig();
  const resolvedWindow = windowMinutes ?? cfg.defaults?.windowMinutes ?? 60;

  // Scoped to the requesting account's own areas — throws NOT_FOUND if a
  // specific areaId was requested but isn't theirs.
  const areas = areaId
    ? [await areaService.getAreaById(areaId, ownerId)]
    : await areaRepository.findAll({ ownerId });

  // Sweeping every area sequentially meant total time scaled with area count —
  // each area's order fetch is an independent Mongo round-trip, so running them
  // concurrently (and reusing that one fetch instead of fetching it twice, once
  // here for category discovery and once inside detectForAreaCategories) cuts
  // both the number and the wall-clock cost of round-trips substantially.
  const alertsByArea = await Promise.all(
    areas.map(async (area) => {
      const orders = await fetchRelevantOrders(area._id.toString(), resolvedWindow);
      const categories = uniqueCategories(orders.flatMap((o) => o.items));
      return detectForAreaCategories(area, categories, resolvedWindow, orders);
    })
  );

  return alertsByArea.flat();
}

hooks.register("post", "order.created", async (ctx) => {
  await runDetectionForOrder(ctx.order);
});

module.exports = { runDetectionForOrder, runManualDetection, fetchRelevantOrders, BASELINE_LOOKBACK_DAYS };