const Recommendation = require("./recommendation.model");

async function create(data) {
  return Recommendation.create(data);
}

/** The newest suggestion for an alert: one long surge can need several. */
async function findByAlertId(alertId) {
  return Recommendation.findOne({ alertId }).sort({ createdAt: -1 });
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
  return Recommendation.findByIdAndUpdate(id, { $set: { status, "metadata.decidedAt": new Date() } }, { returnDocument: "after", runValidators: true });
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
    { $set: { status, "metadata.decidedAt": new Date() } },
    { returnDocument: "after", runValidators: true }
  );
}

async function findSuggested(targetAreaIds) {
  return Recommendation.find({ targetAreaId: { $in: targetAreaIds }, status: "suggested" }).sort({ createdAt: -1 });
}

/** Suggestions someone accepted or dismissed since `since`. */
async function findDecided(targetAreaIds, since) {
  return Recommendation.find({
    targetAreaId: { $in: targetAreaIds },
    status: { $in: ["accepted", "executed", "rejected"] },
    "metadata.decidedAt": { $gte: since },
  });
}

/** Brings an undecided suggestion up to date. Does nothing if it was decided in the meantime. */
async function updateSuggested(id, fields) {
  return Recommendation.updateOne({ _id: id, status: "suggested" }, { $set: fields });
}

/** Closes the undecided suggestion of a surge that is over. */
async function expireForAlert(alertId) {
  return Recommendation.updateMany({ alertId, status: "suggested" }, { $set: { status: "expired" } });
}

async function setMovedUnits(id, movedUnits) {
  return Recommendation.findByIdAndUpdate(id, { $set: { "metadata.movedUnits": movedUnits } }, { returnDocument: "after" });
}

module.exports = { findSuggested, findDecided, updateSuggested, expireForAlert, setMovedUnits, create, findByAlertId, findAll, findById, updateStatus, claimStatusTransition };