const { recalibrateAllAreas } = require("../../engine/enrichers/recalibrate");

async function recalibrate(req, res, next) {
  try {
    const areas = await recalibrateAllAreas();
    res.status(200).json({ success: true, data: areas, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = { recalibrate };