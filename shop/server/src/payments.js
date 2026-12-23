/**
 * Paying online:
 * ("Razorpay" is the practice stand-in while there are no keys, see provider.js.)
 *   1. start    Inventory holds the stock, then Razorpay gets an order to be paid.
 *   2. settle   Razorpay is asked what happened. An approved payment is captured
 *               and the order placed; otherwise the stock goes back.
 * The browser asks for step 2, and a sweep repeats it every minute, so an order
 * is still completed if the shopper pays and then loses their connection.
 */
const { inventory, ShopError } = require("./upstream");
const provider = require("./provider");
const { CURRENCY, toPaise } = require("./money");
const { RAZORPAY_KEY_ID } = require("./config");

const HOLD_MINUTES = 15;
const SWEEP_MS = 60 * 1000;

const step = (order, name, body = {}) =>
  inventory(`/orders/${encodeURIComponent(order.id)}/payment/${name}`, { method: "POST", body });

const unavailable = () =>
  new ShopError("PAYMENT_UNAVAILABLE", "Online payment isn't working right now. Try again, or pay in cash on delivery.", 503);

/** What the browser needs to open Razorpay's payment window. */
async function start(order) {
  if (!order.payment.providerOrderId) {
    let created;
    try {
      created = await provider.createOrder(order.id, order.total);
    } catch (err) {
      console.error(err.message);
      await step(order, "cancel");
      throw unavailable();
    }
    order = await step(order, "attach", { providerOrderId: created.id });
  }
  return {
    keyId: RAZORPAY_KEY_ID,
    providerOrderId: order.payment.providerOrderId,
    amount: toPaise(order.total),
    currency: CURRENCY,
    holdSeconds: (HOLD_MINUTES - 3) * 60, // the window closes before the stock is released
  };
}

async function findPayment(order, status) {
  const id = order.payment.providerOrderId;
  if (!id || (id.startsWith("practice_") && !provider.approve)) return null; // practice orders from before the real keys
  const payments = await provider.listPayments(order.payment.providerOrderId);
  return payments.find((p) => p.status === status && p.amount === toPaise(order.total) && p.currency === CURRENCY) ?? null;
}

/**
 * Brings an order in line with what Razorpay says. `giveUp` returns the stock
 * if nothing was paid. Safe to run twice at once.
 */
async function settle(order, { giveUp = false } = {}) {
  if (order.status === "placed" || order.status === "cancelled") return order;

  const approved = await findPayment(order, "authorized");
  if (approved) {
    await step(order, "claim"); // from here the stock can't be released
    try {
      await provider.capture(approved);
    } catch (err) {
      // Possibly captured by a second request at the same moment; checked below.
      console.warn(err.message);
    }
  }

  const collected = await findPayment(order, "captured");
  if (collected) return step(order, "paid", { paymentId: collected.id, paidWith: collected.method });
  if (approved && (await findPayment(order, "authorized"))) throw unavailable(); // capture failed; the sweep tries again

  if (!giveUp) return order;
  if (approved || order.status === "capturing") await step(order, "unclaim");
  return step(order, "cancel");
}

/** Sends back the money for a cancelled order. Tried again by the sweep if it fails. */
async function refund(order) {
  await provider.refund(order.payment.paymentId, order.id);
  await inventory(`/orders/${encodeURIComponent(order.id)}/refunded`, { method: "POST", body: {} });
}

async function sweep() {
  for (const order of await inventory("/refunds")) {
    await refund(order).catch((err) => console.error(`Refund for order ${order.id}: ${err.message}`));
  }
  for (const order of await inventory("/orders/unpaid")) {
    const giveUp = Date.now() - new Date(order.placedAt).getTime() > HOLD_MINUTES * 60 * 1000;
    await settle(order, { giveUp }).catch((err) => console.error(`Order ${order.id}: ${err.message}`));
  }
}

function startSweep() {
  const run = () => sweep().catch((err) => console.warn(`Checking unpaid orders: ${err.message}`));
  setInterval(run, SWEEP_MS);
  run();
}

module.exports = { start, settle, refund, sweep, startSweep, unavailable };
