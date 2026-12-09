const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const surgeController = require("./surge.controller");

require("./surge.service");

router.use(requireAuth);

router.post("/detect", surgeController.detectManual);
router.get("/", surgeController.listAlerts);

module.exports = router;