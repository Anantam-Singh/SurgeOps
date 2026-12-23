/**
 * area.service.js
 * All business logic + validation for areas.
 * Never builds Mongo queries directly — always goes through the repository.
 */

const areaRepository = require("./area.repository");
const AppError = require("../../middleware/AppError");

function validateGeo(geo) {
  if (
    !geo ||
    !Array.isArray(geo.coordinates) ||
    geo.coordinates.length !== 2 ||
    typeof geo.coordinates[0] !== "number" ||
    typeof geo.coordinates[1] !== "number"
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "geo must be a GeoJSON Point with coordinates: [lng, lat]",
      400
    );
  }
}

async function createArea(payload, ownerId) {
  const { name, city, geo } = payload;

  if (!name || !city) {
    throw new AppError("VALIDATION_ERROR", "name and city are required", 400);
  }
  validateGeo(geo);

  return areaRepository.create({
    ...payload,
    inventoryStoreId: undefined, // only the Inventory sync may link a store
    ownerId,
    geo: { type: "Point", coordinates: geo.coordinates },
  });
}

async function getAreaById(id, ownerId) {
  const area = await areaRepository.findById(id);
  if (!area || area.ownerId !== ownerId) {
    throw new AppError("NOT_FOUND", "Area not found", 404);
  }
  return area;
}

/**
 * @param {object} query - { city, near } where near is "lat,lng" string from query params
 */
async function listAreas(query, ownerId) {
  const { city, near } = query;
  const filters = { ownerId, city };

  if (near) {
    const parts = near.split(",").map((n) => parseFloat(n.trim()));
    if (parts.length !== 2 || parts.some(Number.isNaN)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "near must be in the format lat,lng (e.g. ?near=12.9352,77.6245)",
        400
      );
    }
    filters.near = { lat: parts[0], lng: parts[1] };
  }

  return areaRepository.findAll(filters);
}

const INVENTORY_OWNED_FIELDS = ["name", "city", "geo", "capacity", "categoryStock"];

function assertNotFromInventory(updates) {
  const blocked = Object.keys(updates).filter((key) => INVENTORY_OWNED_FIELDS.includes(key.split(".")[0]));
  if (blocked.length === 0) return;
  throw new AppError("MANAGED_BY_INVENTORY", "This store's details and stock are managed in the Inventory app.", 409);
}

async function updateArea(id, updates, ownerId) {
  // Confirms ownership before allowing any change — findByIdAndUpdate alone
  // would happily update another account's area if the id were guessed.
  const area = await getAreaById(id, ownerId);
  if (area.inventoryStoreId) assertNotFromInventory(updates);
  if (Object.keys(updates).some((key) => key.startsWith("$"))) {
    throw new AppError("VALIDATION_ERROR", "Invalid field name", 400);
  }
  delete updates.inventoryStoreId; // only the Inventory sync may link a store

  // If geo is being updated, validate its shape before hitting the DB
  if (updates.geo) {
    validateGeo(updates.geo);
    updates.geo = { type: "Point", coordinates: updates.geo.coordinates };
  }

  const updated = await areaRepository.updateById(id, updates);
  if (!updated) {
    throw new AppError("NOT_FOUND", "Area not found", 404);
  }
  return updated;
}

const STOCK_CATEGORY_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Manually adjust one category's stock at an area by a signed delta (positive to
 * add stock, negative to remove). Applied atomically in the database (see
 * areaRepository.applyStockDelta) — the same primitive the transfer engine uses
 * when a recommendation is accepted, so a hand-entered restock and an automatic
 * transfer stay consistent and can't clobber each other under concurrency.
 */
async function adjustStock(id, { category, deltaUnits }, ownerId) {
  // Ownership + existence check (throws NOT_FOUND if it isn't this account's).
  const area = await getAreaById(id, ownerId);
  if (area.inventoryStoreId) assertNotFromInventory({ categoryStock: true });

  if (!category || typeof category !== "string" || !STOCK_CATEGORY_RE.test(category)) {
    throw new AppError("VALIDATION_ERROR", "category must be a valid category key", 400);
  }
  const delta = Number(deltaUnits);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new AppError("VALIDATION_ERROR", "deltaUnits must be a non-zero number", 400);
  }

  return areaRepository.applyStockDelta(id, category, delta);
}

/** Used by other modules (orders/surges/recommendations/analytics) to scope
 * their own queries to only the areas this account owns. */
async function getOwnedAreaIds(ownerId) {
  const areas = await areaRepository.findAll({ ownerId });
  return areas.map((a) => a._id.toString());
}

module.exports = {
  createArea,
  getAreaById,
  listAreas,
  updateArea,
  adjustStock,
  getOwnedAreaIds,
};