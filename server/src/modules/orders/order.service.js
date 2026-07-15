/**
 * order.service.js
 * All business logic + validation for orders.
 *
 * Per doc §3.3: the detection pipeline runs asynchronously AFTER order
 * creation so POST /orders stays fast. We fire the "order.created" hook
 * without awaiting it fully blocking the response — Person B's engine
 * registers its handler on this same hook (see middleware/hooks/registry.js)
 * without ever needing to touch this file.
 */

const orderRepository = require("./order.repository");
const productRepository = require("../products/product.repository");
const areaService = require("../areas/area.service");
const AppError = require("../../middleware/AppError");
const hooks = require("../../middleware/hooks/registry");

function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError("VALIDATION_ERROR", "items must be a non-empty array", 400);
  }
  for (const item of items) {
    if (!item.sku || !item.qty || !item.category) {
      throw new AppError(
        "VALIDATION_ERROR",
        "each item requires sku, qty, and category",
        400
      );
    }
  }
}

// Priced server-side from the product catalog — never trust a client-supplied total.
async function computeTotalAmount(items) {
  const products = await productRepository.findBySkus(items.map((i) => i.sku));
  const priceBySku = new Map(products.map((p) => [p.sku, p.unitPrice ?? 0]));
  return items.reduce((total, item) => total + (priceBySku.get(item.sku) ?? 0) * item.qty, 0);
}

async function createOrder(payload, ownerId) {
  const { areaId, items } = payload;

  if (!areaId) {
    throw new AppError("VALIDATION_ERROR", "areaId is required", 400);
  }
  validateItems(items);

  // Confirms the target area actually belongs to whoever's posting this order —
  // without it, any account could write orders into another account's store.
  await areaService.getAreaById(areaId, ownerId);

  const totalAmount = await computeTotalAmount(items);
  const order = await orderRepository.create({ ...payload, totalAmount });

  // Fire-and-forget: don't block the HTTP response on detection/engine work.
  // Person B's surge engine registers a handler on "order.created" — this
  // line never needs to change when that engine is built.
  hooks.run("post", "order.created", { order });

  return order;
}

async function getOrderById(id, ownerId) {
  const order = await orderRepository.findById(id);
  if (!order) {
    throw new AppError("NOT_FOUND", "Order not found", 404);
  }
  // getAreaById throws NOT_FOUND itself if the order's area isn't owned by this account.
  await areaService.getAreaById(order.areaId, ownerId);
  return order;
}

async function listOrders(query, ownerId) {
  const { areaId, from, to, tag, status } = query;

  if (areaId) {
    // A specific area was requested — confirm it's actually theirs.
    await areaService.getAreaById(areaId, ownerId);
    return orderRepository.findAll({ areaId, from, to, tag, status });
  }

  const ownedAreaIds = await areaService.getOwnedAreaIds(ownerId);
  if (ownedAreaIds.length === 0) return [];
  return orderRepository.findAll({ areaId: ownedAreaIds, from, to, tag, status });
}

module.exports = {
  createOrder,
  getOrderById,
  listOrders,
};