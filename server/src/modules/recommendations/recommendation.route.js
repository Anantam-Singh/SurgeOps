const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const recommendationController = require("./recommendation.controller");

router.use(requireAuth);

router.post("/generate", recommendationController.generate);
router.get("/", recommendationController.list);
router.patch("/:id/status", recommendationController.updateStatus);

module.exports = router;