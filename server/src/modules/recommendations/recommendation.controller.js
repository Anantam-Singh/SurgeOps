const recommendationService = require("./recommendation.service");
const recommendationRepository = require("./recommendation.repository");
const areaService = require("../areas/area.service");
const AppError = require("../../middleware/AppError");

// req.userId comes from requireAuth (see recommendation.route.js) — every call here is scoped to it.

async function generate(req, res, next) {
  try {
    const { alertId, withAiRationale } = req.body;
    if (!alertId) {
      throw new AppError("VALIDATION_ERROR", "alertId is required", 400);
    }
    const recommendation = await recommendationService.generateRecommendation({
      alertId,
      withAiRationale,
      ownerId: req.userId,
    });
    res.status(200).json({ success: true, data: recommendation, error: null });
  } catch (err) {
    next(err);
  }
}

async function list(req, res, next) {
  try {
    const { targetAreaId, status } = req.query;

    if (targetAreaId) {
      await areaService.getAreaById(targetAreaId, req.userId); // confirms it's theirs
      const recommendations = await recommendationRepository.findAll({ targetAreaId, status });
      return res.status(200).json({ success: true, data: recommendations, error: null });
    }

    const ownedAreaIds = await areaService.getOwnedAreaIds(req.userId);
    const recommendations = ownedAreaIds.length
      ? await recommendationRepository.findAll({ targetAreaId: ownedAreaIds, status })
      : [];
    res.status(200).json({ success: true, data: recommendations, error: null });
  } catch (err) {
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const { status } = req.body;
    if (!status) {
      throw new AppError("VALIDATION_ERROR", "status is required", 400);
    }
    const recommendation = await recommendationService.updateRecommendationStatus(req.params.id, status, req.userId);
    res.status(200).json({ success: true, data: recommendation, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = { generate, list, updateStatus };
