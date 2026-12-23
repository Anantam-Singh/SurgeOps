/**
 * area.repository.js
 * ONLY this file touches Mongoose/MongoDB for the areas module.
 */

const Area = require("./area.model");

async function create(data) {
  return Area.create(data);
}

async function findById(id) {
  return Area.findById(id);
}

/**
 * @param {object} filters - { ownerId, city, near: { lat, lng } }
 */
async function findAll(filters = {}) {
  const query = {};

  if (filters.ownerId) query.ownerId = filters.ownerId;
  if (filters.city) query.city = filters.city;

  if (filters.near) {
    // Uses the 2dsphere index on `geo` — closest areas first
    query.geo = {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [filters.near.lng, filters.near.lat], // GeoJSON is [lng, lat]
        },
      },
    };
  }

  return Area.find(query);
}

async function updateById(id, updates) {
  return Area.findByIdAndUpdate(id, updates, {
     returnDocument: "after",
    runValidators: true,
  });
}

// Only a fixed category-key charset is ever written into the dotted update path
// below — reject anything else so a caller-supplied category can't inject into
// the aggregation pipeline field paths.
const STOCK_CATEGORY_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Atomically apply a signed delta to one category's stock, in a single
 * aggregation-pipeline update the database evaluates against the current
 * document — no read-then-write, so concurrent transfers/restocks can't clobber
 * each other. Clamps currentUnits at 0, raises the category (and overall)
 * maxUnits to fit so stock is never silently lost, and keeps overall capacity in
 * step with the actual applied change. Creates the category if absent.
 * `category` is a category key (not a product SKU).
 */
async function applyStockDelta(id, category, deltaUnits) {
  if (!STOCK_CATEGORY_RE.test(category)) {
    throw new Error(`Invalid stock category key: ${category}`);
  }
  const curPath = `categoryStock.${category}.currentUnits`;
  const maxPath = `categoryStock.${category}.maxUnits`;
  const cur = { $ifNull: [`$${curPath}`, 0] };

  return Area.findByIdAndUpdate(
    id,
    [
      { $set: { __nc: { $max: [0, { $add: [cur, deltaUnits] }] } } },
      { $set: { __ad: { $subtract: ["$__nc", cur] } } },
      {
        $set: {
          [curPath]: "$__nc",
          [maxPath]: { $max: [{ $ifNull: [`$${maxPath}`, 0] }, "$__nc"] },
          "capacity.currentUnits": { $max: [0, { $add: [{ $ifNull: ["$capacity.currentUnits", 0] }, "$__ad"] }] },
        },
      },
      { $set: { "capacity.maxUnits": { $max: [{ $ifNull: ["$capacity.maxUnits", 0] }, "$capacity.currentUnits"] } } },
      { $unset: ["__nc", "__ad"] },
    ],
    { returnDocument: "after", updatePipeline: true }
  );
}

/** Stores that come from the Inventory app. */
async function findLinked(ownerId) {
  return Area.find({ ownerId, inventoryStoreId: { $type: "string" } });
}

/**
 * Create or update the area behind an Inventory store. The first time, an area
 * with the same name is adopted, which keeps its order history (and so its
 * demand baseline). It may be unlinked, or linked to a store that is not in
 * `currentStoreIds` any more because Inventory was reset.
 */
async function upsertLinkedStore(ownerId, inventoryStoreId, name, fields, currentStoreIds) {
  const options = { returnDocument: "after", runValidators: true };
  const linked = await Area.findOneAndUpdate({ ownerId, inventoryStoreId }, { $set: fields }, options);
  if (linked) return linked;
  return Area.findOneAndUpdate(
    { ownerId, name, inventoryStoreId: { $nin: currentStoreIds } },
    { $set: { ...fields, inventoryStoreId } },
    { ...options, upsert: true, setDefaultsOnInsert: true }
  );
}

module.exports = {
  findLinked,
  upsertLinkedStore,
  create,
  findById,
  findAll,
  updateById,
  applyStockDelta,
};