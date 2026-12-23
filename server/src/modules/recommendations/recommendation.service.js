const recommendationRepository = require("./recommendation.repository");
const surgeRepository = require("../surges/surge.repository");
const areaRepository = require("../areas/area.repository");
const areaService = require("../areas/area.service");
const productRepository = require("../products/product.repository");
const orderRepository = require("../orders/order.repository");
const AppError = require("../../middleware/AppError");
const { getCategoryStock, computeDeficit, findBestSource } = require("../../engine/recommender/transferRecommender");
const { planTransfers, keyOf, PLAN_HOURS } = require("../../engine/recommender/transferPlanner");
const demandForecastModel = require("../../engine/ml/demandForecastModel");
const { describeFeature } = require("../../engine/ml/features");
const userRepository = require("../users/user.repository");
const { INTEGRATION_ACCOUNT_EMAIL } = require("../../config/env");
const { requestTransfer } = require("../integrations/inventoryClient");
const aiService = require("../../ai/aiService");
const { readStores } = require("../surges/network.service");
const hooks = require("../../middleware/hooks/registry");

const VALID_STATUSES = ["suggested", "accepted", "rejected", "executed"];
const CAPACITY_APPLIED_STATUSES = ["accepted", "executed"];
// After a suggestion is dismissed, or a store turned out to have nothing to
// send, the same one isn't made again for this long (a new surge overrides it).
const QUIET_MS = 3 * 60 * 60 * 1000;
const ORDER_MORE_CHANCE = 0.5; // how likely a shortage must be to say "order more" when no store can help
const CHANGE_SHARE = 0.2; // a suggestion is rewritten when one of its figures moved by this share...
const CHANGE_HOURS = 2; // ...or the time left did by this much

/** Share of a category's products that spoil, 0-1. */
async function perishableShare(category) {
  const { items } = await productRepository.findAll({ category }, { page: 1, limit: 100 });
  return items.length ? items.filter((p) => p.perishable).length / items.length : 0;
}

const riskOf = (share) => (share >= 0.5 ? "high" : share > 0 ? "medium" : "low");

async function gatherCandidateAreas(targetArea) {
  // Stock can only move between stores the same system manages: stores linked
  // to the Inventory app trade with each other, unlinked ones likewise.
  const canTrade = (area) => Boolean(area.inventoryStoreId) === Boolean(targetArea.inventoryStoreId);
  const neighborIds = targetArea.neighbors || [];
  const neighborAreas = neighborIds.length
    ? (await Promise.all(neighborIds.map((id) => areaRepository.findById(id)))).filter(Boolean)
    : [];

  // Neighbors must still belong to the same account — a manually-set neighbor
  // list shouldn't be able to route stock out of someone else's store.
  const ownedNeighborAreas = neighborAreas.filter((a) => a.ownerId === targetArea.ownerId && canTrade(a));
  if (ownedNeighborAreas.length > 0) return ownedNeighborAreas;

  const [lng, lat] = targetArea.geo.coordinates;
  // Candidate transfer sources are restricted to the same account — never
  // suggest sourcing stock from another account's fulfillment centers.
  const nearAreas = await areaRepository.findAll({ near: { lat, lng }, ownerId: targetArea.ownerId });
  return nearAreas.filter((a) => a._id.toString() !== targetArea._id.toString() && canTrade(a)).slice(0, 5);
}

async function tryGenerateRationale({ targetArea, sourceArea, category, match, deficit, mlPrediction, outlook }) {
  const context = {
    ...(outlook ? { outlook } : {}),
    area: targetArea.name,
    category,
    transferQty: match?.transferQty ?? 0,
    reorderBufferPct: targetArea.capacity.reorderBufferPct,
    ...(match
      ? {
          source: {
            area: sourceArea?.name,
            surplusUnits: match.reason.sourceSurplusUnits,
            distanceKm: match.reason.distanceKm,
          },
        }
      : {}),
    targetDeficitUnits: Math.floor(deficit),
    ...(mlPrediction?.trained
      ? {
          mlForecast: {
            predictedDemandNextWindow: mlPrediction.predictedDemand,
            confidence: mlPrediction.confidence,
            // Plain words, not feature keys: every provider (offline template
            // or LLM) writes them straight into the explanation.
            topDrivers: mlPrediction.topFeatures.map((f) => describeFeature(f.name)),
          },
        }
      : {}),
  };

  const { rationale, confidence, provider } = await aiService.generateRationale(context);
  return { aiRationale: rationale, aiProvider: provider, confidence };
}

async function getMlPrediction({ targetArea, category }) {
  const surgeService = require("../surges/surge.service");
  // Exactly the history the model's features read (a week for the store's
  // usual level), so a live forecast sees what its training rows saw.
  const from = new Date(Date.now() - demandForecastModel.LIVE_HISTORY_MS);
  const [orders, weekendFactors] = await Promise.all([
    orderRepository.findAll({ areaId: targetArea._id.toString(), from: from.toISOString() }),
    surgeService.getWeekendFactors(targetArea._id),
  ]);
  return demandForecastModel.predictForAreaCategory({
    area: targetArea,
    category,
    orders,
    weekendFactor: weekendFactors[category] ?? 1,
  });
}

const whole = (value) => Math.round(value);

/** Rows with stock levels for the planner. Only stores managed by the same system trade with each other. */
function plannerStores(areas) {
  return areas.map((area) => {
    const buffer = (area.capacity?.reorderBufferPct ?? 15) / 100;
    const categories = area.categoryStock?.keys ? [...area.categoryStock.keys()] : Object.keys(area.categoryStock ?? {});
    const shelves = {};
    for (const category of categories) {
      const { currentUnits, maxUnits } = getCategoryStock(area, category);
      if (maxUnits > 0) shelves[category] = { stock: currentUnits, reserve: maxUnits * buffer };
    }
    return {
      id: area._id.toString(),
      coordinates: area.geo.coordinates,
      neighbors: (area.neighbors ?? []).map(String),
      group: Boolean(area.inventoryStoreId),
      shelves,
    };
  });
}

/** What a suggestion says, from the planner's figures. */
function reasonFor(plan, perishableRisk) {
  const { best } = plan;
  return {
    planHours: PLAN_HOURS,
    targetStock: whole(plan.stock),
    targetSales: whole(plan.sales),
    targetDeficitUnits: Math.max(1, whole(plan.shortUnits)),
    hoursLeft: plan.hoursLeft,
    chanceShort: Math.round(plan.chance * 100) / 100,
    perishableRisk,
    ...(best && {
      distanceKm: Math.round(best.distanceKm * 10) / 10,
      sourceStock: whole(best.sourceStock),
      sourceSales: whole(best.sourceSales),
      sourceSurplusUnits: Math.max(0, whole(best.sourceStock - best.sourceSales)),
      salesSaved: whole(best.saved - best.lost),
      salesLost: whole(best.lost),
      wasteAvoided: Math.max(0, whole(best.wasteAvoided)),
      otherOptions: plan.options
        .filter((o) => o !== best)
        .slice(0, 3)
        .map((o) => ({ areaId: o.sourceId, units: o.units, distanceKm: Math.round(o.distanceKm * 10) / 10, salesSaved: whole(o.saved - o.lost) })),
    }),
  };
}

function hasChanged(old, { sourceAreaId, transferQty, reason, alertId }) {
  const moved = (before = 0, after = 0) => Math.abs(before - after) > Math.max(2, CHANGE_SHARE * before);
  return (
    (old.sourceAreaId ?? null) !== sourceAreaId ||
    (alertId && old.alertId !== alertId) ||
    moved(old.transferQty, transferQty) ||
    ["targetStock", "targetSales", "sourceStock", "wasteAvoided"].some((name) => moved(old.reason?.[name], reason[name])) ||
    Math.abs((old.reason?.hoursLeft ?? PLAN_HOURS) - (reason.hoursLeft ?? PLAN_HOURS)) >= CHANGE_HOURS
  );
}

/**
 * Brings the suggested transfers of an account in line with the latest
 * reading of its stores: new ones, changed ones, and those no longer needed.
 */
async function updatePlan({ network }) {
  const { areas, readings } = network;
  const byId = new Map(areas.map((a) => [a._id.toString(), a]));
  const ids = [...byId.keys()];
  const [open, decided, alerts] = await Promise.all([
    recommendationRepository.findSuggested(ids),
    recommendationRepository.findDecided(ids, new Date(Date.now() - QUIET_MS)),
    surgeRepository.findAll({ areaId: ids, status: "open" }),
  ]);
  const alertOf = new Map(alerts.map((a) => [keyOf(a.areaId, a.category), a]));
  const openOf = new Map();
  for (const rec of open) if (!openOf.has(keyOf(rec.targetAreaId, rec.sku))) openOf.set(keyOf(rec.targetAreaId, rec.sku), rec);

  const dismissed = new Set();
  const nothingToSend = new Set();
  for (const rec of decided) {
    const key = keyOf(rec.targetAreaId, rec.sku);
    const since = alertOf.get(key)?.detectedAt;
    if (rec.status === "rejected") {
      if (!since || since <= rec.metadata.decidedAt) dismissed.add(key);
    } else if (rec.metadata.movedUnits === 0) nothingToSend.add(`${key}|${rec.sourceAreaId}`);
  }

  const freshShares = new Map();
  const categories = new Set(areas.flatMap((a) => [...(a.categoryStock?.keys?.() ?? Object.keys(a.categoryStock ?? {}))]));
  await Promise.all([...categories].map(async (c) => freshShares.set(c, await perishableShare(c))));

  const plans = planTransfers({
    stores: plannerStores(areas),
    readings,
    freshShare: (category) => freshShares.get(category) ?? 0,
    current: new Map([...openOf].map(([key, rec]) => [key, rec.sourceAreaId])),
    skip: (targetId, category, sourceId) =>
      dismissed.has(keyOf(targetId, category)) || nothingToSend.has(`${keyOf(targetId, category)}|${sourceId}`),
  });

  const needed = new Set();
  for (const plan of plans) {
    if (dismissed.has(plan.key) || (!plan.best && plan.chance < ORDER_MORE_CHANCE)) continue;
    needed.add(plan.key);
    const existing = openOf.get(plan.key);
    const targetArea = byId.get(plan.targetId);
    const sourceArea = plan.best ? byId.get(plan.best.sourceId) : null;
    const fields = {
      alertId: alertOf.get(plan.key)?._id.toString() ?? existing?.alertId ?? null,
      sourceAreaId: plan.best?.sourceId ?? null,
      transferQty: plan.best?.units ?? 0,
      reason: reasonFor(plan, riskOf(freshShares.get(plan.category) ?? 0)),
    };
    if (existing && !hasChanged(existing, fields)) continue;

    const mlPrediction = await getMlPrediction({ targetArea, category: plan.category });
    const outlook = { ...fields.reason, sourceName: sourceArea?.name ?? null, surge: alertOf.has(plan.key) };
    const rationale = await tryGenerateRationale({
      targetArea, sourceArea, category: plan.category, deficit: plan.shortUnits, mlPrediction, outlook,
      match: plan.best && { transferQty: plan.best.units, reason: fields.reason },
    });
    const full = { ...fields, mlPrediction, ...rationale, confidence: fields.reason.chanceShort };
    if (existing) await recommendationRepository.updateSuggested(existing._id, full);
    else await recommendationRepository.create({ targetAreaId: plan.targetId, sku: plan.category, status: "suggested", ...full });
  }

  // No longer short (sales slowed down, or stock arrived), or a leftover double.
  for (const rec of open) {
    const key = keyOf(rec.targetAreaId, rec.sku);
    if (readings.has(key) && (!needed.has(key) || openOf.get(key) !== rec)) {
      await recommendationRepository.updateSuggested(rec._id, { status: "expired" });
    }
  }
}

// One at a time, so that two readings can't both create the same suggestion.
let planning = Promise.resolve();
function queuePlan(network) {
  const run = planning.then(() => updatePlan({ network }));
  planning = run.catch(() => {});
  return run;
}

/** The transfer that would help with a surge, or null if the store has enough stock for it. */
async function generateRecommendation({ alertId, withAiRationale = true, ownerId }) {
  // Direct id lookup — the previous findAll({}) pulled every account's alerts
  // into memory just to pick one out by id, which does not scale.
  const matchedAlert = await surgeRepository.findById(alertId);

  if (!matchedAlert) {
    throw new AppError("NOT_FOUND", "Surge alert not found", 404);
  }

  const existing = await recommendationRepository.findByAlertId(alertId);
  if (existing) return existing;

  // ownerId is only passed by the HTTP-facing controller (POST /generate) — the
  // internal "surge.detected" hook below already only ever sees alerts for
  // areas that were resolved through an ownerId-scoped query upstream.
  const targetArea = ownerId
    ? await areaService.getAreaById(matchedAlert.areaId, ownerId)
    : await areaRepository.findById(matchedAlert.areaId);
  if (!targetArea) {
    throw new AppError("NOT_FOUND", "Target area not found", 404);
  }

  const category = matchedAlert.category;
  const network = await readStores(targetArea.ownerId);
  if (network.readings.has(keyOf(targetArea._id.toString(), category))) {
    await queuePlan(network);
    return recommendationRepository.findByAlertId(alertId);
  }

  // Too little history to know what any store will sell: fill the reorder
  // buffer from the nearest store with stock to spare.
  const snapshotDeficit = computeDeficit(targetArea, category);
  const mlPrediction = await getMlPrediction({ targetArea, category });

  // Forward-looking: cover whichever is larger — the current buffer gap, or what the
  // model expects demand to be over the next window.
  const deficit = Math.max(snapshotDeficit, mlPrediction.predictedDemand ?? 0);

  if (deficit < 1) return null;

  const candidateAreas = await gatherCandidateAreas(targetArea);
  const perishableRisk = riskOf(await perishableShare(category));

  const match = findBestSource({ targetArea, candidateAreas, category, deficit, perishableRisk });
  const sourceArea = match ? candidateAreas.find((a) => a._id.toString() === match.sourceAreaId.toString()) : null;

  let aiFields = { aiRationale: null, aiProvider: null, confidence: null };
  if (withAiRationale) {
    aiFields = await tryGenerateRationale({ targetArea, sourceArea, category, match, deficit, mlPrediction });
  }

  const recommendation = await recommendationRepository.create({
    alertId: matchedAlert._id.toString(),
    targetAreaId: targetArea._id,
    sourceAreaId: match?.sourceAreaId ?? null,
    sku: matchedAlert.sku ?? matchedAlert.category,
    transferQty: match?.transferQty ?? 0,
    reason: match?.reason ?? { targetDeficitUnits: Math.floor(deficit), perishableRisk },
    mlPrediction,
    ...aiFields,
    status: "suggested",
  });

  return recommendation;
}

// Accepting a transfer moves real inventory: overall capacity AND the specific
// category's stock (sku holds the category name for category-level recs). Both
// shifts are applied atomically per store (areaRepository.applyStockDelta) so
// concurrent transfers/restocks can't clobber each other. Without the
// categoryStock shift, the deficit that triggered the surge alert (computed from
// categoryStock in transferRecommender.js) would never read as resolved.
async function applyCapacityShift({ targetAreaId, sourceAreaId, sku, transferQty }) {
  if (!transferQty) return;
  await areaRepository.applyStockDelta(targetAreaId, sku, transferQty);
  if (sourceAreaId) await areaRepository.applyStockDelta(sourceAreaId, sku, -transferQty);
}

/**
 * Inventory owns the stock of linked stores, so it makes the move and reports
 * how much it could spare; the new levels come back with its next stock sync.
 */
async function transferInInventory(recommendation, targetArea) {
  const sourceArea = await areaRepository.findById(recommendation.sourceAreaId);
  const integrationUser = await userRepository.findByEmail(INTEGRATION_ACCOUNT_EMAIL);
  const isInventoryAccount = integrationUser?._id.toString() === targetArea.ownerId;
  if (!isInventoryAccount || !sourceArea?.inventoryStoreId || sourceArea.ownerId !== targetArea.ownerId) {
    throw new AppError("NOT_LINKED", "The sending store isn't in the Inventory app, so this transfer can't be made.", 409);
  }
  const { movedUnits } = await requestTransfer({
    recommendationId: recommendation._id.toString(),
    fromStoreId: sourceArea.inventoryStoreId,
    toStoreId: targetArea.inventoryStoreId,
    category: recommendation.sku,
    units: recommendation.transferQty,
  });
  return recommendationRepository.setMovedUnits(recommendation._id, movedUnits);
}

async function updateRecommendationStatus(id, status, ownerId) {
  if (!VALID_STATUSES.includes(status)) {
    throw new AppError("VALIDATION_ERROR", `status must be one of: ${VALID_STATUSES.join(", ")}`, 400);
  }

  const recommendation = await recommendationRepository.findById(id);
  if (!recommendation) {
    throw new AppError("NOT_FOUND", "Recommendation not found", 404);
  }

  // Confirms the recommendation's target area is actually theirs before
  // letting them accept/reject it (accepting also moves real inventory).
  const targetArea = await areaService.getAreaById(recommendation.targetAreaId, ownerId);

  const alreadyApplied = CAPACITY_APPLIED_STATUSES.includes(recommendation.status);
  const willApply = CAPACITY_APPLIED_STATUSES.includes(status);

  if (willApply && !alreadyApplied) {
    // Atomically claim the transition into an applied status. Only the request
    // that wins runs the (now atomic) capacity shift — so two concurrent accepts
    // move stock exactly once, not twice.
    const claimed = await recommendationRepository.claimStatusTransition(id, status, CAPACITY_APPLIED_STATUSES);
    if (claimed) {
      if (targetArea.inventoryStoreId && claimed.sourceAreaId && claimed.transferQty) {
        try {
          return await transferInInventory(claimed, targetArea);
        } catch (err) {
          // Nothing confirmed: put the suggestion back so it can be retried.
          await recommendationRepository.updateStatus(id, recommendation.status);
          throw err;
        }
      }
      await applyCapacityShift(claimed);
      return claimed;
    }
    // Lost the race: another request already applied it. Fall through to set the
    // requested status without shifting stock again.
  }

  return recommendationRepository.updateStatus(id, status);
}

// Every reading of the stores updates the suggestions, surge or not, so the
// frontend only has to read them.
hooks.register("post", "stores.read", async ({ network }) => {
  await queuePlan(network);
});

// A store the model can't read yet is only looked at when a surge is found there.
const isPlanned = ({ alert, network }) => network?.readings.has(keyOf(alert.areaId, alert.category));
for (const event of ["surge.detected", "surge.continued"]) {
  hooks.register("post", event, async (ctx) => {
    if (!isPlanned(ctx)) await generateRecommendation({ alertId: ctx.alert._id.toString() });
  });
}
hooks.register("post", "surge.resolved", async (ctx) => {
  if (!isPlanned(ctx)) await recommendationRepository.expireForAlert(ctx.alert._id.toString());
});

module.exports = { generateRecommendation, updateRecommendationStatus };