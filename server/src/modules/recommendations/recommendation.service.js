const recommendationRepository = require("./recommendation.repository");
const surgeRepository = require("../surges/surge.repository");
const areaRepository = require("../areas/area.repository");
const areaService = require("../areas/area.service");
const productRepository = require("../products/product.repository");
const orderRepository = require("../orders/order.repository");
const AppError = require("../../middleware/AppError");
const { computeDeficit, findBestSource } = require("../../engine/recommender/transferRecommender");
const demandForecastModel = require("../../engine/ml/demandForecastModel");
const { describeFeature } = require("../../engine/ml/features");
const userRepository = require("../users/user.repository");
const { INTEGRATION_ACCOUNT_EMAIL } = require("../../config/env");
const { requestTransfer } = require("../integrations/inventoryClient");
const aiService = require("../../ai/aiService");
const hooks = require("../../middleware/hooks/registry");

const VALID_STATUSES = ["suggested", "accepted", "rejected", "executed"];
const CAPACITY_APPLIED_STATUSES = ["accepted", "executed"];

async function derivePerishableRisk(category) {
  const { items } = await productRepository.findAll({ category }, { page: 1, limit: 100 });
  if (items.length === 0) return "low";
  const perishableCount = items.filter((p) => p.perishable).length;
  const ratio = perishableCount / items.length;
  if (ratio >= 0.5) return "high";
  if (ratio > 0) return "medium";
  return "low";
}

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

async function tryGenerateRationale({ targetArea, sourceArea, category, match, deficit, mlPrediction }) {
  const context = {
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
  const snapshotDeficit = computeDeficit(targetArea, category);
  const mlPrediction = await getMlPrediction({ targetArea, category });

  // Forward-looking: cover whichever is larger — the current buffer gap, or what the
  // model expects demand to be over the next window.
  const deficit = Math.max(snapshotDeficit, mlPrediction.predictedDemand ?? 0);

  if (deficit < 1) return null;

  const candidateAreas = await gatherCandidateAreas(targetArea);
  const perishableRisk = await derivePerishableRisk(category);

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

// Auto-generate a recommendation (with ML prediction + AI/offline rationale) the moment
// a surge alert is detected, so the frontend only has to poll/read — never orchestrate.
hooks.register("post", "surge.detected", async (ctx) => {
  await generateRecommendation({ alertId: ctx.alert._id.toString() });
});

// A store with enough stock at first may run short while the surge goes on.
hooks.register("post", "surge.continued", async (ctx) => {
  await generateRecommendation({ alertId: ctx.alert._id.toString() });
});

hooks.register("post", "surge.resolved", async (ctx) => {
  await recommendationRepository.expireForAlert(ctx.alert._id.toString());
});

module.exports = { generateRecommendation, updateRecommendationStatus };