/**
 * surge.service.js
 * Raises, updates and closes surge alerts. The trained model decides
 * (engine/detectors/trainedDetector.js); stores with less than five days of
 * sales, and windows other than an hour, use the rule in ruleBasedDetector.js.
 * After each check the "stores.read" hook passes the reading on, so that stock
 * transfers are planned from the same figures (recommendation.service.js).
 */

const surgeRepository = require("./surge.repository");
const orderRepository = require("../orders/order.repository");
const areaRepository = require("../areas/area.repository");
const areaService = require("../areas/area.service");
const hooks = require("../../middleware/hooks/registry");
const { readStores, keyOf } = require("./network.service");
const { detectWithModel } = require("../../engine/detectors/trainedDetector");
const { detectSurge, SUSTAINED_WINDOWS } = require("../../engine/detectors/ruleBasedDetector");
const { computeWeekendFactors, WEEKEND_PROFILE_DAYS } = require("../../engine/velocity");
const { getActiveConfig } = require("../../config/thresholds");

const MODEL_WINDOW_MINUTES = 60;
const BASELINE_LOOKBACK_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
// Weekend-vs-weekday demand ratios need a couple of weeks of history; they
// change slowly, so they're cached per area instead of rescanned per order.
const WEEKEND_PROFILE_TTL_MS = 30 * 60 * 1000;
const weekendProfileCache = new Map(); // areaId -> { factors, expiresAt }

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

// Covers the baseline days plus the rule's sustained (multi-window) check.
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

/** What makes this more than noise, kept with the alert for the dashboard and for audits. */
function evidence(result) {
  if (result.chance !== undefined) {
    return { chance: round(result.chance, 3), chanceNeeded: round(result.chanceNeeded, 3) };
  }
  return {
    zScore: round(result.zScore, 2),
    sustainedZScore: result.sustainedZScore === null ? null : round(result.sustainedZScore, 2),
    confirmedBy: result.confirmedBy,
    weekendFactor: result.weekendFactor,
    minZScore: result.minZScore,
  };
}

/** Checks the given categories of one store. Returns the alerts it opened. */
async function checkStore({ area, categories, windowMinutes, network, cfg }) {
  const areaId = area._id.toString();
  const created = [];
  let orders = null; // only the rule needs them

  for (const category of categories) {
    try {
      const reading = windowMinutes === MODEL_WINDOW_MINUTES ? network.readings.get(keyOf(areaId, category)) : null;
      let result;
      if (reading) {
        result = detectWithModel({ reading, area, category, cfg });
      } else {
        orders ??= await fetchRelevantOrders(areaId, windowMinutes);
        const weekendFactor = (await getWeekendFactors(areaId))[category] ?? 1;
        result = await detectSurge({ orders, area, category, windowMinutes, weekendFactor });
      }

      if (!result.surgeDetected) {
        // Demand has subsided since a prior alert opened: close it, so nobody
        // sees (or pays for) a surge that is over.
        const ended = await surgeRepository.resolveOpenAlert(area._id, category, null);
        if (ended) await hooks.run("post", "surge.resolved", { alert: ended, network });
        continue;
      }

      const numbers = {
        baselineDemand: round(result.baselineDemand, 1),
        currentDemand: result.currentDemand,
        surgePercentage: round(result.surgePercentage, 2),
        thresholdUsed: result.thresholdUsed,
        windowMinutes: result.windowMinutes,
        severity: result.severity,
        detectorStrategy: result.detectorStrategy,
        metadata: evidence(result),
      };

      // Still surging: keep the numbers and severity current, so a warning that
      // grows into a critical surge is shown (and acted on) as one.
      const existing = await surgeRepository.findOpenAlert(area._id, category, null);
      if (existing) {
        await surgeRepository.updateOpenAlert(existing._id, numbers);
        await hooks.run("post", "surge.continued", { alert: existing, network });
        continue;
      }

      const alert = await surgeRepository.create({ areaId: area._id, category, sku: null, ...numbers, status: "open", detectedAt: new Date() });
      created.push(alert);
      // hooks.run never throws, so a failing listener can't stop detection.
      await hooks.run("post", "surge.detected", { alert, network });
    } catch (err) {
      if (err.code !== "INSUFFICIENT_BASELINE") {
        console.error(`Surge detection failed for area ${area._id} / ${category}:`, err);
      }
    }
  }
  return created;
}

/**
 * Reads all stores of an account and checks some or all of them.
 * @param {Map<string, Iterable<string>>} [touched] area id -> categories to check; everything if left out
 */
async function detectInStores({ ownerId, touched = null, windowMinutes }) {
  const cfg = await getActiveConfig();
  const network = await readStores(ownerId);
  const minutes = windowMinutes ?? cfg.defaults?.windowMinutes ?? MODEL_WINDOW_MINUTES;
  const created = [];
  for (const area of network.areas) {
    const id = area._id.toString();
    if (touched && !touched.has(id)) continue;
    const categories = touched?.get(id) ?? network.categories.get(id) ?? [];
    created.push(...(await checkStore({ area, categories, windowMinutes: minutes, network, cfg })));
  }
  await hooks.run("post", "stores.read", { ownerId, network });
  return created;
}

// One check at a time: two at once could each see "no open alert" and open two.
let chain = Promise.resolve();
function inTurn(job) {
  const run = chain.then(job);
  chain = run.catch(() => {});
  return run;
}

const waiting = new Map(); // ownerId -> Map(area id -> Set of categories)

/** Checks these categories soon. Requests that come in while a check runs are answered together by the next one. */
function queueDetection(ownerId, areaId, categories = []) {
  const joined = waiting.get(ownerId);
  const touched = joined ?? new Map();
  if (areaId) {
    if (!touched.has(areaId)) touched.set(areaId, new Set());
    for (const category of categories) touched.get(areaId).add(category);
  }
  if (joined) return;
  waiting.set(ownerId, touched);
  inTurn(() => {
    waiting.delete(ownerId);
    return detectInStores({ ownerId, touched });
  }).catch((err) => console.error("Surge detection failed:", err.message));
}

async function runDetectionForOrder(order) {
  const area = await areaRepository.findById(order.areaId);
  if (area) queueDetection(area.ownerId, area._id.toString(), order.items.map((i) => i.category));
}

/** Everything an account sells, now. Also closes alerts of stores that went quiet. */
const checkAllStores = (ownerId) => inTurn(() => detectInStores({ ownerId }));

async function runManualDetection({ areaId, windowMinutes }, ownerId) {
  if (!areaId) return inTurn(() => detectInStores({ ownerId, windowMinutes }));
  // Throws NOT_FOUND if the store isn't theirs.
  const area = await areaService.getAreaById(areaId, ownerId);
  return inTurn(() => detectInStores({ ownerId, windowMinutes, touched: new Map([[area._id.toString(), undefined]]) }));
}

hooks.register("post", "order.created", async (ctx) => {
  await runDetectionForOrder(ctx.order);
});

module.exports = {
  queueDetection,
  checkAllStores,
  runManualDetection,
  runDetectionForOrder,
  fetchRelevantOrders,
  getWeekendFactors,
  BASELINE_LOOKBACK_DAYS,
};
