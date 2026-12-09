const surgeService = require("./surge.service");
const surgeRepository = require("./surge.repository");
const areaService = require("../areas/area.service");
const AppError = require("../../middleware/AppError");

// req.userId comes from requireAuth (see surge.route.js) — every call here is scoped to it.

async function detectManual(req, res, next) {
  try {
    const { areaId, windowMinutes, strategy } = req.body;

    if (strategy && strategy !== "rule_based_v1") {
      throw new AppError("VALIDATION_ERROR", `Unsupported strategy: ${strategy}`, 400);
    }

    const alerts = await surgeService.runManualDetection({ areaId, windowMinutes }, req.userId);
    res.status(200).json({ success: true, data: alerts, error: null });
  } catch (err) {
    next(err);
  }
}

async function listAlerts(req, res, next) {
  try {
    const { areaId, category, status } = req.query;

    if (areaId) {
      await areaService.getAreaById(areaId, req.userId); // confirms it's theirs
      const alerts = await surgeRepository.findAll({ areaId, category, status });
      return res.status(200).json({ success: true, data: alerts, error: null });
    }

    const ownedAreaIds = await areaService.getOwnedAreaIds(req.userId);
    const alerts = ownedAreaIds.length
      ? await surgeRepository.findAll({ areaId: ownedAreaIds, category, status })
      : [];
    res.status(200).json({ success: true, data: alerts, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = { detectManual, listAlerts };
