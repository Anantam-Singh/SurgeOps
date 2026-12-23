/**
 * product.repository.js
 * ONLY this file touches Mongoose/MongoDB for the products module.
 * No business logic here — just query building and execution.
 */

const Product = require("./product.model");

async function create(data) {
  return Product.create(data);
}

async function findById(id) {
  return Product.findById(id);
}

async function findBySku(sku) {
  return Product.findOne({ sku });
}

async function findBySkus(skus) {
  return Product.find({ sku: { $in: skus } });
}

/**
 * @param {object} filters - { category, tag }
 * @param {object} pagination - { page, limit }
 */
async function findAll(filters = {}, pagination = {}) {
  const query = {};

  if (filters.category) query.category = filters.category;
  if (filters.tag) query.tags = filters.tag; // matches if tag is in the tags array

  const page = Math.max(parseInt(pagination.page, 10) || 1, 1);
  const limit = Math.min(parseInt(pagination.limit, 10) || 20, 100);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Product.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Product.countDocuments(query),
  ]);

  return { items, total, page, limit };
}

async function updateById(id, updates) {
  return Product.findByIdAndUpdate(id, updates, {
    returnDocument: "after",
    runValidators: true,
  });
}

async function deleteById(id) {
  return Product.findByIdAndDelete(id);
}

async function upsertBySku(sku, fields) {
  return Product.findOneAndUpdate({ sku }, { $set: fields }, { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true });
}

module.exports = {
  upsertBySku,
  create,
  findById,
  findBySku,
  findBySkus,
  findAll,
  updateById,
  deleteById,
};