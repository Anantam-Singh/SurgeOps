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

/**
 * Atomically move to `status` only if the doc is not already in one of
 * `appliedStatuses`. Returns the updated doc if this call won the transition, or
 * null if another request had already applied it — the caller uses that to run
 * the capacity shift exactly once, closing the accept-race double-apply.
 */
async function claimStatusTransition(id, status, appliedStatuses) {
  return Recommendation.findOneAndUpdate(
    { _id: id, status: { $nin: appliedStatuses } },
    { $set: { status } },
    { returnDocument: "after", runValidators: true }
  );
}

/** Closes the undecided suggestion of a surge that is over. */
async function expireForAlert(alertId) {
  return Recommendation.updateMany({ alertId, status: "suggested" }, { $set: { status: "expired" } });
}

async function setMovedUnits(id, movedUnits) {
  return Recommendation.findByIdAndUpdate(id, { $set: { "metadata.movedUnits": movedUnits } }, { returnDocument: "after" });
}

module.exports = { expireForAlert, setMovedUnits, create, findByAlertId, findAll, findById, updateStatus, claimStatusTransition };