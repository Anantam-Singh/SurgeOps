const demandForecastModel = require("../../engine/ml/demandForecastModel");

async function status(req, res, next) {
  try {
    res.status(200).json({ success: true, data: demandForecastModel.getStatus(), error: null });
  } catch (err) {
    next(err);
  }
}

async function train(req, res, next) {
  try {
    const data = await demandForecastModel.trainFromDatabase();
    res.status(200).json({ success: true, data, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = { status, train };
