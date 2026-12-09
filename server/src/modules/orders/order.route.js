/**
 * order.route.js
 * HTTP surface for /api/orders (see doc §5.1)
 * Note: no PATCH/DELETE — orders are immutable event records.
 */

const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const orderController = require("./order.controller");

router.use(requireAuth);

router.get("/", orderController.listOrders);       // GET /api/orders?areaId=&from=&to=&tag=&status=
router.get("/:id", orderController.getOrder);       // GET /api/orders/:id
router.post("/", orderController.createOrder);      // POST /api/orders — triggers detection pipeline
// POST /api/orders/simulate — { areaId, category?, orders, durationMinutes, eventTags? }
// Generates a realistic burst of traffic for one store, then sweeps detection once.
router.post("/simulate", orderController.simulateBurst);

module.exports = router;