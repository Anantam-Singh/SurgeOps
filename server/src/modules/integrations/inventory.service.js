/**
 * inventory.service.js
 * Input from the Inventory app: its stores and stock levels become this
 * account's areas, and its orders feed the surge detector. Everything belongs
 * to one SurgeOps account (INTEGRATION_ACCOUNT_EMAIL).
 */

const userRepository = require("../users/user.repository");
const areaRepository = require("../areas/area.repository");
const productRepository = require("../products/product.repository");
const orderRepository = require("../orders/order.repository");
const surgeRepository = require("../surges/surge.repository");
const recommendationRepository = require("../recommendations/recommendation.repository");
const surgeService = require("../surges/surge.service");
const AppError = require("../../middleware/AppError");
const { INTEGRATION_ACCOUNT_EMAIL } = require("../../config/env");

const CATEGORY_RE = /^[a-z0-9_-]{2,30}$/;
const SWEEP_MS = 60 * 1000;
const TOP_SKUS = 3;

let lastStockSyncAt = null;
let lastOrderAt = null;

async function getOwnerId() {
  const user = await userRepository.findByEmail(INTEGRATION_ACCOUNT_EMAIL);
  if (!user) {
    throw new AppError(
      "INTEGRATION_ACCOUNT_MISSING",
      `SurgeOps has no account for ${INTEGRATION_ACCOUNT_EMAIL}. Run "npm run demo:data" in server/, or register it.`,
      409
    );
  }
  return user._id.toString();
}

const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);

/** Levels are absolute: the latest snapshot replaces whatever was here. */
async function syncStock({ stores, products }) {
  if (!Array.isArray(stores) || !Array.isArray(products)) {
    throw new AppError("VALIDATION_ERROR", "stores and products must be arrays", 400);
  }
  const ownerId = await getOwnerId();

  for (const { sku, name, category, subCategory, unitPrice, perishable } of products) {
    if (typeof sku !== "string" || !CATEGORY_RE.test(category)) {
      throw new AppError("VALIDATION_ERROR", `Product ${sku} needs a sku and a simple category key`, 400);
    }
    await productRepository.upsertBySku(sku, { name, category, subCategory, unitPrice, perishable: Boolean(perishable) });
  }

  const currentStoreIds = stores.map((s) => s.storeId);
  for (const store of stores) {
    if (typeof store.storeId !== "string" || !store.name || store.coordinates?.length !== 2) {
      throw new AppError("VALIDATION_ERROR", "each store needs storeId, name and coordinates", 400);
    }
    const categoryStock = {};
    for (const [category, level] of Object.entries(store.categoryStock ?? {})) {
      if (!CATEGORY_RE.test(category)) throw new AppError("VALIDATION_ERROR", `Invalid category ${category}`, 400);
      categoryStock[category] = { currentUnits: count(level.currentUnits), maxUnits: count(level.maxUnits) };
    }
    const sum = (field) => Object.values(categoryStock).reduce((total, level) => total + level[field], 0);

    await areaRepository.upsertLinkedStore(ownerId, store.storeId, store.name, {
      name: store.name,
      city: store.city,
      geo: { type: "Point", coordinates: store.coordinates },
      capacity: {
        maxUnits: sum("maxUnits"),
        currentUnits: sum("currentUnits"),
        reorderBufferPct: store.reorderBufferPct ?? 15,
      },
      categoryStock,
      "config.surgeSensitivity": store.surgeSensitivity ?? "medium",
    }, currentStoreIds);
  }

  lastStockSyncAt = new Date();
  return { stores: stores.length, products: products.length };
}

// Detection runs one at a time: two overlapping runs for the same store could
// each see "no open alert" and open two.
let detectionQueue = Promise.resolve();
function queueDetection(areaId, categories) {
  detectionQueue = detectionQueue
    .then(() => surgeService.runDetectionForOrder({ areaId, items: categories.map((category) => ({ category })) }))
    .catch((err) => console.error(`Surge detection failed for area ${areaId}:`, err.message));
  return detectionQueue;
}

function validateOrder(order, areaByStore) {
  if (typeof order.orderId !== "string" || !order.orderId) return "orderId is missing";
  if (!areaByStore.has(order.storeId)) return "unknown store";
  if (Number.isNaN(new Date(order.placedAt).getTime())) return "invalid placedAt";
  const itemsOk =
    Array.isArray(order.items) &&
    order.items.length > 0 &&
    order.items.every((i) => typeof i.sku === "string" && Number.isInteger(i.qty) && i.qty > 0 && CATEGORY_RE.test(i.category));
  return itemsOk ? null : "invalid items";
}

/** Safe to repeat: an order that is already stored is confirmed, not duplicated. */
async function ingestOrders({ orders }) {
  if (!Array.isArray(orders) || orders.length > 200) {
    throw new AppError("VALIDATION_ERROR", "orders must be an array of at most 200", 400);
  }
  const areas = await areaRepository.findLinked(await getOwnerId());
  const areaByStore = new Map(areas.map((a) => [a.inventoryStoreId, a]));

  const accepted = [];
  const rejected = [];
  const touched = new Map(); // areaId -> categories

  for (const order of orders) {
    const reason = validateOrder(order, areaByStore);
    if (reason) {
      rejected.push({ orderId: order.orderId, reason });
      continue;
    }
    const areaId = areaByStore.get(order.storeId)._id.toString();
    const isNew = await orderRepository.createExternal({
      externalId: order.orderId,
      areaId,
      items: order.items.map(({ sku, qty, category }) => ({ sku, qty, category })),
      totalAmount: count(order.total),
      placedAt: new Date(order.placedAt),
      eventTags: ["inventory"],
    });
    accepted.push(order.orderId);
    if (!isNew) continue;
    lastOrderAt = new Date();
    if (!touched.has(areaId)) touched.set(areaId, new Set());
    order.items.forEach((i) => touched.get(areaId).add(i.category));
  }

  for (const [areaId, categories] of touched) queueDetection(areaId, [...categories]);
  return { accepted, rejected };
}

/**
 * Orders cancelled after they were sent here never became sales, so they stop
 * counting as demand. Otherwise ordering and cancelling could fake a surge.
 */
async function withdrawOrders({ orderIds }) {
  if (!Array.isArray(orderIds) || orderIds.length > 200 || !orderIds.every((id) => typeof id === "string")) {
    throw new AppError("VALIDATION_ERROR", "orderIds must be an array of at most 200 ids", 400);
  }
  const areaIds = (await areaRepository.findLinked(await getOwnerId())).map((a) => a._id.toString());
  for (const id of orderIds) {
    const order = await orderRepository.removeExternal(id, areaIds);
    if (order) queueDetection(order.areaId, [...new Set(order.items.map((i) => i.category))]);
  }
  return { withdrawn: orderIds };
}

/** Best-selling products of a category in the alert's window. */
function topSkus(orders, category) {
  const units = new Map();
  for (const { sku, qty, category: c } of orders.flatMap((o) => o.items)) {
    if (c === category) units.set(sku, (units.get(sku) ?? 0) + qty);
  }
  return [...units].sort((a, b) => b[1] - a[1]).slice(0, TOP_SKUS).map(([sku, qty]) => ({ sku, units: qty }));
}

/** Open surges in the Inventory app's own store ids. */
async function listSurges() {
  const areas = await areaRepository.findLinked(await getOwnerId());
  if (areas.length === 0) return [];
  const areaById = new Map(areas.map((a) => [a._id.toString(), a]));
  const alerts = await surgeRepository.findAll({ areaId: [...areaById.keys()], status: "open" });

  return Promise.all(
    alerts.map(async (alert) => {
      const [recommendation, orders] = await Promise.all([
        recommendationRepository.findByAlertId(alert._id.toString()),
        orderRepository.findForDemandProfile(alert.areaId, new Date(Date.now() - alert.windowMinutes * 60 * 1000)),
      ]);
      return {
        storeId: areaById.get(alert.areaId).inventoryStoreId,
        category: alert.category,
        severity: alert.severity,
        surgePercentage: Math.round(alert.surgePercentage),
        currentDemand: alert.currentDemand,
        baselineDemand: alert.baselineDemand,
        windowMinutes: alert.windowMinutes,
        detectedAt: alert.detectedAt,
        topSkus: topSkus(orders, alert.category),
        forecastUnits: recommendation?.mlPrediction?.trained ? recommendation.mlPrediction.predictedDemand : null,
        transferPending: recommendation?.status === "suggested" && recommendation.transferQty > 0,
      };
    })
  );
}

/** For the dashboard: is this account fed by the Inventory app, and how fresh is it? */
async function getStatus(ownerId) {
  const areas = await areaRepository.findLinked(ownerId);
  return {
    linkedStores: areas.length,
    ordersReceived: await orderRepository.countExternal(areas.map((a) => a._id.toString())),
    lastStockSyncAt: areas.length ? lastStockSyncAt : null,
    lastOrderAt: areas.length ? lastOrderAt : null,
  };
}

/**
 * Orders are what trigger detection, so a store that goes quiet would keep its
 * alert open forever, and the shop would keep limiting those items. Re-check
 * open alerts every minute.
 */
async function recheckOpenAlerts() {
  const user = await userRepository.findByEmail(INTEGRATION_ACCOUNT_EMAIL);
  if (!user) return;
  const areaIds = (await areaRepository.findLinked(user._id.toString())).map((a) => a._id.toString());
  if (areaIds.length === 0) return;
  for (const alert of await surgeRepository.findAll({ areaId: areaIds, status: "open" })) {
    await queueDetection(alert.areaId, [alert.category]);
  }
}

function startAlertSweep() {
  setInterval(() => {
    recheckOpenAlerts().catch((err) => console.error("Open alert re-check failed:", err.message));
  }, SWEEP_MS).unref();
}

module.exports = { syncStock, ingestOrders, withdrawOrders, listSurges, getStatus, startAlertSweep, validateOrder, topSkus };
