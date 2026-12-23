/**
 * Stands in for Razorpay while you try the shop on your own computer, so the
 * whole way through (hold the stock, pay, place the order, refund) works before
 * you have keys. No money, no bank and no card details are involved. It has the
 * same functions as razorpay.js and forgets everything on a restart.
 *
 * Never on for a public shop: see PRACTICE_PAYMENTS in config.js.
 */
const { randomBytes } = require("crypto");
const { PRACTICE_PAYMENTS } = require("./config");
const { CURRENCY, METHODS, toPaise } = require("./money");

const orders = new Map(); // provider order id -> { amount, payments }
const signatures = new Map(); // payment id -> { providerOrderId, signature }
const newId = (kind) => `practice_${kind}_${randomBytes(8).toString("hex")}`;

async function createOrder(orderId, rupees) {
  const id = newId("order");
  orders.set(id, { amount: toPaise(rupees), payments: [] });
  return { id };
}

/** The shopper pressed Pay in the practice window. Returns what Razorpay would tell the browser. */
function approve(providerOrderId, method) {
  const order = orders.get(providerOrderId);
  if (!order || !METHODS.includes(method)) return null;
  const payment = { id: newId("payment"), status: "authorized", amount: order.amount, currency: CURRENCY, method };
  order.payments.push(payment);
  const signature = randomBytes(32).toString("hex");
  signatures.set(payment.id, { providerOrderId, signature });
  return { paymentId: payment.id, signature };
}

async function listPayments(providerOrderId) {
  if (!providerOrderId.startsWith("practice_")) throw new Error(`${providerOrderId} was made with Razorpay. Put the keys back to finish it.`);
  return orders.get(providerOrderId)?.payments ?? [];
}

async function capture(payment) {
  payment.status = "captured";
  return payment;
}

const refund = async (paymentId) => ({ id: paymentId });

function isSignatureValid(providerOrderId, paymentId, signature) {
  const known = signatures.get(paymentId);
  return known?.providerOrderId === providerOrderId && known.signature === signature;
}

module.exports = { enabled: PRACTICE_PAYMENTS, createOrder, listPayments, capture, refund, isSignatureValid, approve };
