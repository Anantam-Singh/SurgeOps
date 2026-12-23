/**
 * Every change to stock goes through this file: it changes the level with a
 * single conditional update, so two buyers can't take the same last unit, and
 * records a movement for the ledger.
 */
const { randomBytes } = require("crypto");
const { EventEmitter } = require("events");
const { Store, Product, Stock, Movement } = require("./models");
const { AppError, badRequest, notFound } = require("./lib/errors");

/** Emits "changed" after stock, products or orders change (see surgeopsSync.js). */
const events = new EventEmitter();
const changed = () => events.emit("changed");

/** Takes `qty` only if that many are on hand. Returns the updated row, or null. */
const take = (storeId, sku, qty) =>
  Stock.findOneAndUpdate({ storeId, sku, onHand: { $gte: qty } }, { $inc: { onHand: -qty } }, { returnDocument: "after" });

const put = (storeId, sku, qty) =>
  Stock.findOneAndUpdate({ storeId, sku }, { $inc: { onHand: qty } }, { returnDocument: "after" });

const record = (type, row, delta, extra = {}) => ({ type, storeId: row.storeId, sku: row.sku, delta, balance: row.onHand, ...extra });

const wholeNumber = (value, min, message) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > 100000) throw badRequest(message);
  return n;
};

/**
 * A manager's manual change.
 *  received    — `units` arrived
 *  written_off — `units` were damaged, expired or lost
 *  counted     — a shelf count found exactly `units`
 */
async function adjust({ storeId, sku, action, units, note = "", by = "" }) {
  const row = await Stock.findOne({ storeId, sku });
  if (!row) throw notFound("That product isn't stocked at this store.");

  let updated;
  let delta;
  if (action === "received") {
    delta = wholeNumber(units, 1, "Enter how many units arrived.");
    // More than the shelf holds is allowed, and raises the shelf's capacity.
    updated = await put(storeId, sku, delta);
    if (updated.onHand > updated.capacity) {
      updated = await Stock.findOneAndUpdate({ storeId, sku }, { $max: { capacity: updated.onHand } }, { returnDocument: "after" });
    }
  } else if (action === "written_off") {
    const qty = wholeNumber(units, 1, "Enter how many units to write off.");
    updated = await take(storeId, sku, qty);
    if (!updated) throw new AppError("NOT_ENOUGH_STOCK", `Only ${row.onHand} units are on hand.`, 409);
    delta = -qty;
  } else if (action === "counted") {
    const qty = wholeNumber(units, 0, "Enter the number of units counted.");
    // Only applies if nothing sold since the level was read.
    updated = await Stock.findOneAndUpdate(
      { storeId, sku, onHand: row.onHand },
      { $set: { onHand: qty }, $max: { capacity: qty } },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("STOCK_MOVED", "Stock changed while you were saving. Check the level and try again.", 409);
    delta = qty - row.onHand;
  } else {
    throw badRequest("action must be received, written_off or counted.");
  }

  if (delta !== 0) await Movement.create(record(action, updated, delta, { note, by }));
  changed();
  return updated;
}

/** A code for a product whose name is all we were given: "Green tea" -> GREEN-TEA-3F9A. */
function skuFor(name) {
  const words = String(name ?? "").toUpperCase().normalize("NFKD").replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 18).replace(/-+$/, "");
  return `${words || "ITEM"}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

async function createProduct(input) {
  const { sku = skuFor(input.name), name, size, category, subCategory, unitPrice, perishable, capacity } = input;
  const shelf = wholeNumber(capacity ?? 100, 1, "Shelf capacity must be a whole number above 0.");
  const sameName = { $regex: `^${String(name ?? "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" };
  if (name && (await Product.exists({ name: sameName, size: String(size ?? "").trim() }))) throw badRequest(`${name} is already in the list.`);
  const product = await Product.create({ sku, name, size, category, subCategory, unitPrice, perishable });
  const stores = await Store.find({}, { _id: 1 });
  await Stock.insertMany(stores.map((s) => ({ storeId: s._id, sku: product.sku, onHand: 0, capacity: shelf })));
  changed();
  return product;
}

/**
 * A delivery: many items arrive at one store at once. A line is either
 * { sku, units } or { product, units } for something new. Everything is checked
 * before anything is added, and `batchId` makes a repeated request harmless.
 */
async function receiveMany({ storeId, batchId, lines, by = "", allowNew = true }) {
  if (typeof batchId !== "string" || batchId.length < 8 || batchId.length > 64) throw badRequest("batchId is required.");
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 500) throw badRequest("Add between 1 and 500 items.");
  if (!(await Store.exists({ _id: storeId }))) throw notFound("Store not found.");

  const known = new Map();
  const fresh = [];
  for (const { sku, product, units } of lines) {
    const qty = wholeNumber(units, 1, "Every item needs a whole number above 0.");
    if (product) {
      if (!allowNew) throw new AppError("OWNER_ONLY", "Only the owner can add new products. Leave them out, or ask the owner.", 403);
      await new Product({ ...product, sku: skuFor(product.name) }).validate();
      fresh.push({ product, qty });
    } else known.set(sku, (known.get(sku) ?? 0) + qty);
  }
  const found = await Stock.countDocuments({ storeId, sku: { $in: [...known.keys()] } });
  if (found !== known.size) throw badRequest("One of these items isn't sold at this store any more. Reload the page and try again.");
  if (await Movement.exists({ ref: batchId })) return { items: known.size + fresh.length, repeated: true };

  for (const { product, qty } of fresh) known.set((await createProduct({ ...product, sku: undefined })).sku, qty);
  let units = 0;
  for (const [sku, qty] of known) {
    let row = await put(storeId, sku, qty);
    if (row.onHand > row.capacity) row = await Stock.findOneAndUpdate({ storeId, sku }, { $max: { capacity: row.onHand } }, { returnDocument: "after" });
    await Movement.create(record("received", row, qty, { ref: batchId, by }));
    units += qty;
  }
  changed();
  return { items: known.size, units };
}

async function updatePrice(sku, unitPrice) {
  const price = Number(unitPrice);
  if (!Number.isFinite(price) || price < 1) throw badRequest("Price must be at least ₹1.");
  const product = await Product.findOneAndUpdate({ sku }, { $set: { unitPrice: price } }, { returnDocument: "after" });
  if (!product) throw notFound("Product not found.");
  changed();
  return product;
}

module.exports = { events, changed, take, put, record, adjust, receiveMany, createProduct, updatePrice };
