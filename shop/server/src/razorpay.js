/**
 * The few Razorpay calls the shop needs. https://razorpay.com/docs/api
 *
 * Payments are captured by hand (see payments.js). One that is never captured
 * is returned to the shopper by Razorpay without us doing anything.
 */
const { createHmac, randomBytes, timingSafeEqual } = require("crypto");
const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_API_URL } = require("./config");

const CURRENCY = "INR";
const RETURN_UNCAPTURED_AFTER_MIN = 24 * 60;

const enabled = Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
const toPaise = (rupees) => Math.round(rupees * 100);

async function call(path, body, headers = {}) {
  const res = await fetch(`${RAZORPAY_API_URL}/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...headers,
      Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`,
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Razorpay ${path}: ${json?.error?.description ?? `status ${res.status}`}`);
  return json;
}

const createOrder = (orderId, rupees) =>
  call("/orders", {
    amount: toPaise(rupees),
    currency: CURRENCY,
    // Razorpay refuses a receipt it has seen before, so each attempt gets its own.
    receipt: `${orderId}-${randomBytes(4).toString("hex")}`,
    payment: {
      capture: "manual",
      capture_options: { manual_expiry_period: RETURN_UNCAPTURED_AFTER_MIN, refund_speed: "normal" },
    },
  });

const listPayments = async (providerOrderId) => (await call(`/orders/${encodeURIComponent(providerOrderId)}/payments`)).items;

const capture = (payment) =>
  call(`/payments/${encodeURIComponent(payment.id)}/capture`, { amount: payment.amount, currency: payment.currency });

/** Returns the whole payment. The key makes a repeated request refund only once. */
const refund = (paymentId, orderId) =>
  call(`/payments/${encodeURIComponent(paymentId)}/refund`, { speed: "normal", notes: { orderId } }, { "X-Refund-Idempotency": `refund-${orderId}` });

/** Proves that the browser's "payment succeeded" message really came from Razorpay. */
function isSignatureValid(providerOrderId, paymentId, signature) {
  const expected = createHmac("sha256", RAZORPAY_KEY_SECRET).update(`${providerOrderId}|${paymentId}`).digest();
  const given = Buffer.from(String(signature), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

module.exports = { enabled, CURRENCY, toPaise, createOrder, listPayments, capture, refund, isSignatureValid };
