const { Store, Product, Stock, Movement, Order } = require("./models");
const { AppError, badRequest, notFound } = require("./lib/errors");
const stock = require("./stock");

const MAX_UNITS_PER_LINE = 50;

/** Combines repeated SKUs and checks quantities. */
function mergeLines(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 60) throw badRequest("The order has no items.");
  const lines = new Map();
  for (const { sku, qty, unitPrice } of items) {
    const units = Number(qty);
    if (typeof sku !== "string" || !Number.isInteger(units) || units < 1) throw badRequest("Each item needs a sku and a whole quantity.");
    const line = lines.get(sku) ?? { sku, qty: 0, unitPrice };
    line.qty += units;
    if (line.qty > MAX_UNITS_PER_LINE) throw badRequest(`At most ${MAX_UNITS_PER_LINE} units of one item per order.`);
    lines.set(sku, line);
  }
  return [...lines.values()];
}

/**
 * Takes stock for every line, or for none of them. `idempotencyKey` makes a
 * retried request return the original order instead of selling twice. An order
 * paid online only holds the stock until payments.js marks it paid or cancels it.
 */
async function placeOrder({ idempotencyKey, storeId, customer, items, paymentMethod = "cash", note = "", coupon = null, tip = 0, etaMinutes = null }) {
  if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8) throw badRequest("idempotencyKey is required.");

  if (!["cash", "online"].includes(paymentMethod)) throw badRequest("Choose how to pay.");

  const previous = await Order.findOne({ idempotencyKey });
  if (previous) return finished(previous);

  if (!(await Store.exists({ _id: storeId }))) throw notFound("Store not found.");
  const lines = mergeLines(items);
  const products = new Map((await Product.find({ sku: { $in: lines.map((l) => l.sku) } })).map((p) => [p.sku, p]));

  const orderItems = lines.map(({ sku, qty, unitPrice }) => {
    const p = products.get(sku);
    if (!p) throw badRequest(`Unknown product ${sku}.`);
    // The shop may charge more than the list price during a surge, within reason.
    const price = unitPrice === undefined ? p.unitPrice : Number(unitPrice);
    if (!(price >= 0 && price <= p.unitPrice * 2)) throw badRequest(`Price for ${sku} is out of range.`);
    return { sku, name: p.name, size: p.size, category: p.category, qty, listPrice: p.unitPrice, unitPrice: price };
  });

  const itemsTotal = orderItems.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const discount = Number(coupon?.discount ?? 0);
  if (!(discount >= 0 && discount < itemsTotal)) throw badRequest("The discount is out of range.");

  if (!(Number.isInteger(tip) && tip >= 0 && tip <= 500)) throw badRequest("The tip is out of range.");
  if (etaMinutes !== null && !(Number.isInteger(etaMinutes) && etaMinutes >= 1 && etaMinutes <= 240)) throw badRequest("The delivery time is out of range.");

  let order;
  try {
    order = await Order.create({
      idempotencyKey,
      storeId,
      customer,
      items: orderItems,
      payment: { method: paymentMethod },
      note,
      coupon: { code: coupon?.code ?? null, discount },
      tip,
      etaMinutes,
      total: itemsTotal - discount + tip,
    });
  } catch (err) {
    // The same request arrived twice at once, and the other one got here first.
    if (err.code === 11000) return finished(await Order.findOne({ idempotencyKey }));
    throw err;
  }

  const taken = [];
  try {
    for (const item of orderItems) {
      const row = await stock.take(storeId, item.sku, item.qty);
      if (!row) {
        const available = (await Stock.findOne({ storeId, sku: item.sku }))?.onHand ?? 0;
        throw new AppError(
          "OUT_OF_STOCK",
          available ? `Only ${available} of ${item.name} left.` : `${item.name} just sold out.`,
          409,
          { sku: item.sku, available }
        );
      }
      taken.push({ item, row });
    }
  } catch (err) {
    for (const { item } of taken) await stock.put(storeId, item.sku, item.qty);
    await Order.deleteOne({ _id: order._id }); // frees the key so the shopper can fix the cart and retry
    throw err;
  }

  await Movement.insertMany(taken.map(({ item, row }) => stock.record("sale", row, -item.qty, { ref: order._id.toString() })));
  order.status = paymentMethod === "online" ? "awaiting_payment" : "placed";
  await order.save();
  stock.changed();
  return order;
}

function finished(order) {
  if (["placed", "awaiting_payment", "capturing"].includes(order?.status)) return order;
  if (order?.status === "cancelled") throw new AppError("ORDER_CANCELLED", "This order was cancelled. Place it again.", 409);
  throw new AppError("IN_PROGRESS", "This order is already being placed. Try again in a moment.", 409);
}

module.exports = { placeOrder, mergeLines, MAX_UNITS_PER_LINE };
