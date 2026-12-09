/**
 * ml.route.js
 * HTTP surface for /api/ml — transparency + manual control over the demand
 * forecast model (engine/ml/demandForecastModel.js).
 */

const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const mlController = require("./ml.controller");

// Training is expensive, event-loop-blocking work — nobody unauthenticated
// should be able to trigger it (or probe model state).
router.use(requireAuth);

router.get("/status", mlController.status);   // GET /api/ml/status
router.post("/train", mlController.train);    // POST /api/ml/train — manual retrain trigger

module.exports = router;
