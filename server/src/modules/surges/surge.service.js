const surgeRepository = require("./surge.repository");
const orderRepository = require("../orders/order.repository");
const areaRepository = require("../areas/area.repository");
const areaService = require("../areas/area.service");
const hooks = require("../../middleware/hooks/registry");
const { detectSurge, SUSTAINED_WINDOWS } = require("../../engine/detectors/ruleBasedDetector");
const { computeWeekendFactors, WEEKEND_PROFILE_DAYS } = require("../../engine/velocity");
const { getActiveConfig } = require("../../config/thresholds");

const BASELINE_LOOKBACK_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
// Weekend-vs-weekday demand ratios need a couple of weeks of history; they
// change slowly, so they're cached per area instead of rescanned per order.
const WEEKEND_PROFILE_TTL_MS = 30 * 60 * 1000;
const weekendProfileCache = new Map(); // areaId -> { factors, expiresAt }

function uniqueCategories(items) {
  return [...new Set(items.map((i) => i.category))];
}

// Covers the baseline days plus the detector's sustained (multi-window) check.
async function fetchRelevantOrders(areaId, windowMinutes) {
  const lookbackMs = BASELINE_LOOKBACK_DAYS * DAY_MS + SUSTAINED_WINDOWS * windowMinutes * 60 * 1000;
  const from = new Date(Date.now() - lookbackMs);
  return orderRepository.findAll({ areaId, from: from.toISOString() });
}

/** Weekend ÷ weekday demand per category for an area ({} until there's enough history). */
async function getWeekendFactors(areaId) {
  const key = areaId.toString();
  const cached = weekendProfileCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.factors;

  const from = new Date(Date.now() - (WEEKEND_PROFILE_DAYS + 1) * DAY_MS);
  const orders = await orderRepository.findForDemandProfile(key, from);
  const factors = computeWeekendFactors(orders, { days: WEEKEND_PROFILE_DAYS });
  weekendProfileCache.set(key, { factors, expiresAt: Date.now() + WEEKEND_PROFILE_TTL_MS });
  return factors;
}

async function detectForAreaCategories(area, categories, windowMinutes, preFetchedOrders) {
  const orders = preFetchedOrders || (await fetchRelevantOrders(area._id.toString(), windowMinutes));
  const weekendFactors = await getWeekendFactors(area._id);
  const createdAlerts = [];

  for (const category of categories) {
    try {
      const weekendFactor = weekendFactors[category] ?? 1;
      const result = await detectSurge({ orders, area, category, windowMinutes, weekendFactor });
      if (!result.surgeDetected) {
        // Demand has subsided since a prior alert opened — close it out so the
        // UI stops showing a stale "critical" badge for activity that's no
        // longer happening.
        const ended = await surgeRepository.resolveOpenAlert(area._id, category, null);
        if (ended) await hooks.run("post", "surge.resolved", { alert: ended });
        continue;
      }

      const reading = {
        baselineDemand: Math.round(result.baselineDemand * 10) / 10,
        currentDemand: result.currentDemand,
        surgePercentage: Math.round(result.surgePercentage * 100) / 100,
        thresholdUsed: result.thresholdUsed,
        windowMinutes: result.windowMinutes,
        severity: result.severity,
        // Why this isn't just noise: standard deviations above normal for the
        // latest window, and for the latest two windows when that is what
        // confirmed it (see ruleBasedDetector.js), plus the weekend adjustment.
        metadata: {
          zScore: Math.round(result.zScore * 100) / 100,
          sustainedZScore: result.sustainedZScore === null ? null : Math.round(result.sustainedZScore * 100) / 100,
          confirmedBy: result.confirmedBy,
          weekendFactor: result.weekendFactor,
          minZScore: result.minZScore,
        },
      };

      // Still surging: keep the numbers and severity current, so a warning that
      // grows into a critical surge is shown (and acted on) as one.
      const existing = await surgeRepository.findOpenAlert(area._id, category, null);
      if (existing) {
        await surgeRepository.updateOpenAlert(existing._id, reading);
        await hooks.run("post", "surge.continued", { alert: existing });
        continue;
      }

      const alert = await surgeRepository.create({
        areaId: area._id,
        category,
        sku: null,
        ...reading,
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

module.exports = { runDetectionForOrder, runManualDetection, fetchRelevantOrders, getWeekendFactors, BASELINE_LOOKBACK_DAYS };