/**
 * inventory.route.js
 * HTTP surface for /api/integrations/inventory. All routes are called by the
 * Inventory and shop servers with the shared key, except /status, which the
 * SurgeOps dashboard reads as the signed-in user.
 */

const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const requireIntegrationKey = require("./requireIntegrationKey");
const inventoryService = require("./inventory.service");

const ok = (res, data) => res.status(200).json({ success: true, data, error: null });

router.get("/status", requireAuth, async (req, res) => ok(res, await inventoryService.getStatus(req.userId)));

router.use(requireIntegrationKey);
router.put("/stock", async (req, res) => ok(res, await inventoryService.syncStock(req.body ?? {})));
router.post("/orders", async (req, res) => ok(res, await inventoryService.ingestOrders(req.body ?? {})));
router.post("/orders/cancelled", async (req, res) => ok(res, await inventoryService.withdrawOrders(req.body ?? {})));
router.get("/surges", async (req, res) => ok(res, await inventoryService.listSurges()));

module.exports = router;
