const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const enrichmentController = require("./enrichment.controller");

// Recalibration hits the external weather API and rewrites every area's
// enrichment metadata — not something an unauthenticated caller should trigger.
router.use(requireAuth);

router.post("/recalibrate", enrichmentController.recalibrate);

module.exports = router;