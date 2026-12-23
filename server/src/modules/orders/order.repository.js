/**
 * order.repository.js
 * ONLY this file touches Mongoose/MongoDB for the orders module.
 */

const Order = require("./order.model");

async function create(data) {
  return Order.create(data);
}

/**
 * Just what demand profiling needs (time + line items) for one area since
 * `from`, as plain objects: a 14-day scan stays cheap.
 */
async function findForDemandProfile(areaId, from) {
  return Order.find({ areaId, placedAt: { $gte: from } }, { placedAt: 1, items: 1 }).lean();
}

/** What forecast training reads, as plain objects: whole order documents took most of a small server's memory. */
async function findForTraining(areaId, from) {
  return Order.find(
    { areaId, placedAt: { $gte: from } },
    { areaId: 1, placedAt: 1, "items.category": 1, "items.qty": 1, "metadata.weatherAtOrder.condition": 1 }
  ).lean();
}

/** Units sold per area, category and calendar day (server time) in [from, to). */
async function dailyUnits(areaIds, from, to) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return Order.aggregate([
    { $match: { areaId: { $in: areaIds }, placedAt: { $gte: from, $lt: to } } },
    { $unwind: "$items" },
    {
      $group: {
        _id: { areaId: "$areaId", category: "$items.category", day: { $dateToString: { date: "$placedAt", format: "%Y-%m-%d", timezone } } },
        units: { $sum: "$items.qty" },
      },
    },
    { $project: { _id: 0, areaId: "$_id.areaId", category: "$_id.category", day: "$_id.day", units: 1 } },
  ]);
}

/**
 * Units sold per area and category in each of the last `hours` hours, counted
 * back from `now` (hour 0 = the last 60 minutes). Hours without sales are left out.
 */
async function hourlyUnits(areaIds, now, hours) {
  const HOUR_MS = 60 * 60 * 1000;
  return Order.aggregate([
    { $match: { areaId: { $in: areaIds }, placedAt: { $gt: new Date(now.getTime() - hours * HOUR_MS), $lte: now } } },
    { $unwind: "$items" },
    {
      $group: {
        _id: { areaId: "$areaId", category: "$items.category", hour: { $floor: { $divide: [{ $subtract: [now, "$placedAt"] }, HOUR_MS] } } },
        units: { $sum: "$items.qty" },
      },
    },
    { $project: { _id: 0, areaId: "$_id.areaId", category: "$_id.category", hour: "$_id.hour", units: 1 } },
  ]);
}

/** Whether the area has any order in [from, to), optionally with a line in `category`. */
async function hasOrdersBetween(areaId, from, to, category) {
  const query = { areaId, placedAt: { $gte: from, $lt: to } };
  if (category) query["items.category"] = category;
  return (await Order.exists(query)) !== null;
}

/** Bulk insert — one round-trip for a whole simulated burst. */
async function createMany(docs) {
  if (!docs.length) return [];
  return Order.insertMany(docs);
}

async function findById(id) {
  return Order.findById(id);
}

/**
 * @param {object} filters - { areaId (string or array), from, to, tag, status }
 */
async function findAll(filters = {}) {
  const query = {};

  if (filters.areaId) {
    query.areaId = Array.isArray(filters.areaId) ? { $in: filters.areaId } : filters.areaId;
  }
  if (filters.tag) query.eventTags = filters.tag;
  if (filters.status) query.status = filters.status;

  if (filters.from || filters.to) {
    query.placedAt = {};
    if (filters.from) query.placedAt.$gte = new Date(filters.from);
    if (filters.to) query.placedAt.$lte = new Date(filters.to);
  }

  return Order.find(query).sort({ placedAt: -1 });
}

/** Stores an order from another app. Returns false if it was already stored. */
async function createExternal(data) {
  try {
    await Order.create(data);
    return true;
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
}

/** Takes back an order from another app. Returns it, or null if it was already gone. */
async function removeExternal(externalId, areaIds) {
  return Order.findOneAndDelete({ externalId, areaId: { $in: areaIds } });
}

async function countExternal(areaIds) {
  return Order.countDocuments({ areaId: { $in: areaIds }, externalId: { $type: "string" } });
}

module.exports = {
  findForTraining,
  createExternal,
  removeExternal,
  countExternal,
  findForDemandProfile,
  dailyUnits,
  hourlyUnits,
  hasOrdersBetween,
  create,
  createMany,
  findById,
  findAll,
};