/** What happens to an order after it is placed: packed, delivered or cancelled. */
const { Order, Movement } = require("./models");
const { AppError, badRequest, notFound } = require("./lib/errors");
const stock = require("./stock");

const NEXT = { received: "packing", packing: "on_the_way", on_the_way: "delivered" };

/**
 * `to` must be the next stage, so two people clicking at once can't skip one.
 * With a storeId, only an order of that store can be moved.
 */
async function advance(id, to, storeId = null) {
  const from = Object.keys(NEXT).find((stage) => NEXT[stage] === to);
  if (!from) throw badRequest("Unknown stage.");
  const mine = { _id: id, ...(storeId && { storeId }) };
  const order = await Order.findOneAndUpdate(
    { ...mine, status: "placed", stage: from },
    { $set: { stage: to, [`stageTimes.${to}`]: new Date() } },
    { returnDocument: "after" }
  );
  if (order) return order;
  if (!(await Order.exists(mine))) throw notFound("Order not found.");
  throw new AppError("WRONG_STAGE", "Someone already moved this order on. The list is up to date now.", 409);
}

/** Returns an order's items to the shelf. */
async function restock(order, note) {
  const rows = [];
  for (const { sku, qty } of order.items) {
    const row = await stock.put(order.storeId, sku, qty);
    if (row) rows.push(stock.record("sale_cancelled", row, qty, { ref: order._id.toString(), note }));
  }
  await Movement.insertMany(rows);
  stock.changed();
}

/** By the shopper, until packing starts. Money already paid is marked to be refunded. */
async function cancelByShopper(id) {
  const order = await Order.findOneAndUpdate(
    { _id: id, status: "placed", stage: "received" },
    [
      {
        $set: {
          status: "cancelled",
          stage: "cancelled",
          "stageTimes.cancelled": "$$NOW",
          "payment.refund": { $cond: [{ $eq: ["$payment.method", "online"] }, "due", null] },
        },
      },
    ],
    { returnDocument: "after", updatePipeline: true }
  );
  if (order) {
    await restock(order, "Cancelled by the shopper");
    return order;
  }
  const current = await Order.findById(id);
  if (!current) throw notFound("Order not found.");
  if (current.stage === "cancelled") return current;
  throw new AppError("TOO_LATE", "This order is already being packed, so it can't be cancelled.", 409);
}

/** The shopper's rating of a delivered order. A later one replaces it. */
async function giveFeedback(id, { rating, comment = "" }) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw badRequest("Choose 1 to 5 stars.");
  if (typeof comment !== "string" || comment.length > 300) throw badRequest("The comment is too long.");
  const feedback = { rating, comment: comment.trim(), at: new Date() };
  const order = await Order.findOneAndUpdate({ _id: id, stage: "delivered" }, { $set: { feedback } }, { returnDocument: "after" });
  if (order) return order;
  if (!(await Order.exists({ _id: id }))) throw notFound("Order not found.");
  throw new AppError("TOO_EARLY", "You can rate an order once it has arrived.", 409);
}

const refundsDue = () => Order.find({ "payment.refund": "due" }).limit(100);
const refundSent = (id) => Order.findOneAndUpdate({ _id: id, "payment.refund": "due" }, { $set: { "payment.refund": "sent" } });

module.exports = { NEXT, advance, restock, cancelByShopper, giveFeedback, refundsDue, refundSent };
