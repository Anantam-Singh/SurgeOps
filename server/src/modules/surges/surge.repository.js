const SurgeAlert = require("./surgeAlert.model");

async function create(data) {
  return SurgeAlert.create(data);
}

async function findById(id) {
  return SurgeAlert.findById(id);
}

async function findOpenAlert(areaId, category, sku) {
  return SurgeAlert.findOne({
    areaId,
    category,
    sku: sku ?? null,
    status: "open",
  });
}

async function findAll(filters = {}) {
  const query = {};
  if (filters.areaId) {
    query.areaId = Array.isArray(filters.areaId) ? { $in: filters.areaId } : filters.areaId;
  }
  if (filters.category) query.category = filters.category;
  if (filters.status) query.status = filters.status;
  return SurgeAlert.find(query).sort({ detectedAt: -1 });
}

async function resolveOpenAlert(areaId, category, sku) {
  return SurgeAlert.findOneAndUpdate(
    { areaId, category, sku: sku ?? null, status: "open" },
    { $set: { status: "resolved", resolvedAt: new Date() } }
  );
}

/** Keeps an open alert's numbers current while the surge goes on. */
async function updateOpenAlert(id, fields) {
  return SurgeAlert.updateOne({ _id: id, status: "open" }, { $set: fields });
}

module.exports = { updateOpenAlert, create, findById, findOpenAlert, findAll, resolveOpenAlert };