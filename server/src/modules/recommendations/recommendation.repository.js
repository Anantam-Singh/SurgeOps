const Recommendation = require("./recommendation.model");

async function create(data) {
  return Recommendation.create(data);
}

async function findByAlertId(alertId) {
  return Recommendation.findOne({ alertId });
}

async function findAll(filters = {}) {
  const query = {};
  if (filters.targetAreaId) {
    query.targetAreaId = Array.isArray(filters.targetAreaId) ? { $in: filters.targetAreaId } : filters.targetAreaId;
  }
  if (filters.status) query.status = filters.status;
  return Recommendation.find(query).sort({ createdAt: -1 });
}

async function findById(id) {
  return Recommendation.findById(id);
}

async function updateStatus(id, status) {
  return Recommendation.findByIdAndUpdate(id, { status }, { returnDocument: "after", runValidators: true });
}

module.exports = { create, findByAlertId, findAll, findById, updateStatus };