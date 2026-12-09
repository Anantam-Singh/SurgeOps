/**
 * order.controller.js
 * Request/response translation ONLY.
 * No database access, no business logic — delegates entirely to the service.
 * req.userId comes from requireAuth (see order.route.js) — every call here is scoped to it.
 */

const orderService = require("./order.service");

async function createOrder(req, res, next) {
  try {
    const order = await orderService.createOrder(req.body, req.userId);
    // Per doc §5.1 response shape: { order, alertsPending: true }
    res.status(201).json({
      success: true,
      data: { order, alertsPending: true },
      error: null,
    });
  } catch (err) {
    next(err);
  }
}

async function simulateBurst(req, res, next) {
  try {
    const summary = await orderService.simulateBurst(req.body, req.userId);
    res.status(201).json({ success: true, data: summary, error: null });
  } catch (err) {
    next(err);
  }
}

async function getOrder(req, res, next) {
  try {
    const order = await orderService.getOrderById(req.params.id, req.userId);
    res.status(200).json({ success: true, data: order, error: null });
  } catch (err) {
    next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const { areaId, from, to, tag, status } = req.query;
    const orders = await orderService.listOrders({ areaId, from, to, tag, status }, req.userId);
    res.status(200).json({ success: true, data: orders, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createOrder,
  simulateBurst,
  getOrder,
  listOrders,
};
