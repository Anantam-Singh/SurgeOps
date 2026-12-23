/**
 * The steps of an order that is paid online. Each one is a single conditional
 * update, so stock can't be returned while its payment is being collected.
 * The shop talks to the payment provider; this file never does.
 */
const { Order } = require("./models");
const { AppError, badRequest, notFound } = require("./lib/errors");
const stock = require("./stock");
const { restock } = require("./fulfilment");

const OPEN = ["awaiting_payment", "capturing"];

async function move(id, from, set) {
  const order = await Order.findOneAndUpdate({ _id: id, status: { $in: from } }, { $set: set }, { returnDocument: "after" });
  if (order) return order;
  const current = await Order.findById(id);
  if (!current) throw notFound("Order not found.");
  if (current.status === set.status) return current; // a repeated request
  throw new AppError("WRONG_STATE", `The order is already ${current.status.replace("_", " ")}.`, 409);
}

/** Remembers which payment provider order belongs to this order. The first one wins. */
async function attach(id, { providerOrderId }) {
  if (typeof providerOrderId !== "string" || !providerOrderId) throw badRequest("providerOrderId is required.");
  await Order.updateOne(
    { _id: id, status: "awaiting_payment", "payment.providerOrderId": null },
    { $set: { "payment.providerOrderId": providerOrderId } }
  );
  const order = await Order.findById(id);
  if (!order) throw notFound("Order not found.");
  return order;
}

/** Blocks cancelling while the money is being collected. */
const claim = (id) => move(id, OPEN, { status: "capturing" });

/** The payment turned out not to be collectable. */
const unclaim = (id) => move(id, ["capturing"], { status: "awaiting_payment" });

/** The money is in: from here on it is a sale like any other. */
async function paid(id, { paymentId, paidWith = null }) {
  if (typeof paymentId !== "string" || !paymentId) throw badRequest("paymentId is required.");
  if (paidWith !== null && !/^[a-z_]{1,20}$/.test(paidWith)) throw badRequest("paidWith is invalid.");
  const order = await move(id, OPEN, { status: "placed", placedAt: new Date(), "payment.paymentId": paymentId, "payment.paidWith": paidWith });
  stock.changed();
  return order;
}

/** Puts the held stock back on the shelf. */
async function cancel(id) {
  const before = await Order.findOneAndUpdate({ _id: id, status: "awaiting_payment" }, { $set: { status: "cancelled" } });
  if (!before) return move(id, [], { status: "cancelled" });
  await restock(before, "Not paid");
  return Order.findById(id);
}

const findOpen = () => Order.find({ status: { $in: OPEN } }).sort({ placedAt: 1 }).limit(100);

module.exports = { steps: { attach, claim, unclaim, paid, cancel }, findOpen };
