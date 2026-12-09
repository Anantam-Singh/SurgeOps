/**
 * order.repository.js
 * ONLY this file touches Mongoose/MongoDB for the orders module.
 */

const Order = require("./order.model");

async function create(data) {
  return Order.create(data);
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

module.exports = {
  create,
  createMany,
  findById,
  findAll,
};