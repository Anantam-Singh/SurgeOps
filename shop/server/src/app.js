const express = require("express");
const cors = require("cors");
const { CLIENT_URL, SURGE_PRICING, RAZORPAY_KEY_ID, DELIVERY_RADIUS_KM, GEOCODER_URL, MAP_TILE_URL } = require("./config");
const { inventory, getSurges, ShopError } = require("./upstream");
const { applySurge, quoteCart } = require("./surgeRules");
const provider = require("./provider");
const practice = require("./practicePayments");
const payments = require("./payments");
const { nearestWarehouse, readLocation } = require("./delivery");
const { addressAt, findPlaces } = require("./places");
const { COUPONS, applyCoupon } = require("./coupons");
const boughtTogether = require("../data/bought-together.json");

const app = express();
app.use(cors({ origin: CLIENT_URL }));
app.use(express.json({ limit: "50kb" }));

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data, error: null });
const MAX_TIP = 500;
const invalid = (message) => new ShopError("VALIDATION_ERROR", message, 400);

async function loadCatalog(storeId) {
  if (typeof storeId !== "string" || !storeId) throw invalid("Choose a store first.");
  const [products, { surges }] = await Promise.all([
    inventory(`/catalog?storeId=${encodeURIComponent(storeId)}`),
    getSurges(),
  ]);
  const here = surges.filter((s) => s.storeId === storeId);
  return { products: products.map((p) => applySurge(p, here, { surgePricing: SURGE_PRICING })), surges: here };
}

function readItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 60) throw invalid("Your cart is empty.");
  for (const { sku, qty } of items) {
    if (typeof sku !== "string" || !Number.isInteger(qty) || qty < 1) throw invalid("The cart has an invalid item.");
  }
  return items;
}

const publicOrder = ({ payment, customer, key, ...order }) => ({
  ...order,
  paymentMethod: payment.method,
  paidWith: payment.paidWith, // upi, card, netbanking...; null until paid online
  practice: Boolean(payment.providerOrderId?.startsWith("practice_")),
  refund: payment.refund,
});

const ordersOf = (customerId) => inventory(`/orders?customerId=${encodeURIComponent(customerId)}`);
const isFirstOrder = async (customerId) => !(await ordersOf(customerId)).some((o) => o.status === "placed");

const readText = (value, max, message) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) throw invalid(message);
  return text;
};

/** An Indian mobile number as ten digits; "" if none was given. */
const readPhone = (value) => {
  if (value === undefined || value === "") return "";
  const digits = String(value).replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  if (!/^[6-9]\d{9}$/.test(digits)) throw invalid("Enter a 10-digit mobile number.");
  return digits;
};

/** Only the nearest warehouse may sell to an address, and only within range. Returns the delivery time. */
async function checkService(location, storeId) {
  const found = nearestWarehouse(await inventory("/stores"), location);
  if (!found?.inRange) throw new ShopError("SERVICE_NOT_AVAILABLE", `Service not available. We deliver within ${DELIVERY_RADIUS_KM} km of our warehouses.`, 409);
  if (found.store.id !== storeId) throw new ShopError("STORE_CHANGED", `${found.store.name} is the closest warehouse to this address. Check your cart again.`, 409);
  return found.etaMinutes;
}

app.get("/api/health", (req, res) => ok(res, { service: "shop" }));

app.get("/api/config", (req, res) =>
  ok(res, {
    onlinePayment: provider.enabled,
    // practice: a stand-in without Razorpay; test: Razorpay without real money
    paymentMode: provider === practice ? "practice" : RAZORPAY_KEY_ID.startsWith("rzp_test_") ? "test" : "live",
    radiusKm: DELIVERY_RADIUS_KM,
    tileUrl: MAP_TILE_URL,
    placeSearch: Boolean(GEOCODER_URL),
  })
);

app.get("/api/stores", async (req, res) => ok(res, await inventory("/stores")));

const locationOf = ({ lng, lat }) => {
  const location = readLocation([Number.parseFloat(lng), Number.parseFloat(lat)]);
  if (!location) throw invalid("Choose a place on the map.");
  return location;
};

/** The warehouse for a place. `inRange: false` means service isn't available there. */
app.get("/api/service", async (req, res) => {
  const found = nearestWarehouse(await inventory("/stores"), locationOf(req.query));
  if (!found) throw new ShopError("SHOP_CLOSED", "No warehouse is open right now.", 503);
  ok(res, found);
});

app.get("/api/places/at", async (req, res) => ok(res, { address: await addressAt(locationOf(req.query)) }));

app.get("/api/places/search", async (req, res) => {
  const query = readText(req.query.q, 120, "Type a place to look for.");
  const places = await findPlaces(query, req.query.lng ? locationOf(req.query) : null);
  if (!places) throw new ShopError("LOOKUP_BUSY", "Place search isn't working right now. Move the map to your address instead.", 503);
  ok(res, places);
});

app.get("/api/catalog", async (req, res) => {
  const { products, surges } = await loadCatalog(req.query.storeId);
  ok(res, {
    products: products.map((p) => ({ ...p, goesWith: boughtTogether[p.sku] ?? [] })),
    surges: surges.map(({ category, severity, surgePercentage, detectedAt }) => ({ category, severity, surgePercentage, detectedAt })),
  });
});

app.get("/api/coupons", (req, res) => ok(res, COUPONS));

/** What a coupon is worth for these items, so the shopper sees it before ordering. */
app.post("/api/coupons/check", async (req, res) => {
  const { storeId, customerId, code } = req.body ?? {};
  const { products } = await loadCatalog(storeId);
  const { total } = quoteCart(readItems(req.body?.items), products);
  const result = applyCoupon(code, total, { isFirstOrder: await isFirstOrder(readText(customerId, 64, "Reload the page and try again.")) });
  if (result.reason) throw new ShopError("COUPON_REFUSED", result.reason, 409);
  ok(res, result);
});

/**
 * Prices and limits are worked out again here, never taken from the browser.
 * If they no longer match what the shopper saw, nothing is ordered and they
 * get the new cart to confirm.
 *
 * With paymentMethod "online" the answer has `payment`, and the order only counts
 * once /payment/confirm says it is placed.
 */
app.post("/api/orders", async (req, res) => {
  const { storeId, customerId, idempotencyKey, expectedTotal, paymentMethod = "cash", couponCode, note = "", tip = 0 } = req.body ?? {};
  const items = readItems(req.body?.items);
  const customer = {
    id: readText(customerId, 64, "Reload the page and try again."),
    name: readText(req.body.name, 80, "Enter your name."),
    address: readText(req.body.address, 240, "Enter a delivery address."),
    phone: readPhone(req.body.phone),
    location: readLocation(req.body.location),
  };
  if (!customer.location) throw invalid("Set your delivery address on the map.");
  const key = readText(idempotencyKey, 64, "Reload the page and try again.");

  if (typeof note !== "string" || note.length > 120) throw invalid("The delivery note is too long.");
  if (!Number.isInteger(tip) || tip < 0 || tip > MAX_TIP) throw invalid(`A tip can be up to ₹${MAX_TIP}.`);
  if (paymentMethod !== "cash" && paymentMethod !== "online") throw invalid("Choose how to pay.");
  if (paymentMethod === "online" && !provider.enabled) throw payments.unavailable();
  const answer = async (order) =>
    ok(res, { ...publicOrder(order), ...(order.status === "awaiting_payment" && { payment: await payments.start(order) }) }, 201);

  // A retry of an order that already went through must not be re-priced.
  const previous = await inventory(`/orders/lookup?${new URLSearchParams({ customerId: customer.id, key })}`);
  if (previous && previous.status !== "cancelled") return answer(previous);

  const etaMinutes = await checkService(customer.location, storeId);
  const { products } = await loadCatalog(storeId);
  const quote = quoteCart(items, products);
  let coupon = null;
  if (couponCode && quote.changes.length === 0) {
    coupon = applyCoupon(couponCode, quote.total, { isFirstOrder: await isFirstOrder(customer.id) });
    if (coupon.reason) throw new ShopError("COUPON_REFUSED", coupon.reason, 409);
  }
  if (quote.changes.length > 0 || quote.total - (coupon?.discount ?? 0) + tip !== expectedTotal) {
    const message = quote.changes.map((c) => c.message).join(" ") || "Prices changed while you were shopping. Check the new total.";
    throw new ShopError("CART_CHANGED", message, 409, quote);
  }

  const order = await inventory("/orders", {
    method: "POST",
    body: {
      idempotencyKey: key,
      storeId,
      customer,
      items: quote.lines.map(({ sku, qty, unitPrice }) => ({ sku, qty, unitPrice })),
      paymentMethod,
      note,
      coupon,
      tip,
      etaMinutes,
    },
  });
  await answer(order);
});

async function findOwnOrder(req) {
  const customerId = readText(req.body?.customerId, 64, "Reload the page and try again.");
  const order = await inventory(`/orders/lookup?${new URLSearchParams({ customerId, id: req.params.id })}`);
  if (!order) throw new ShopError("NOT_FOUND", "Order not found.", 404);
  return order;
}

/** The practice window's Pay button. Answers what Razorpay would give the browser. */
app.post("/api/orders/:id/payment/practice", async (req, res) => {
  const proof = provider === practice ? practice.approve((await findOwnOrder(req)).payment.providerOrderId, req.body.method) : null;
  if (!proof) throw new ShopError("NOT_FOUND", "This practice payment is no longer open. Start again from your cart.", 404);
  ok(res, proof);
});

/** Razorpay told the browser that the payment succeeded. */
app.post("/api/orders/:id/payment/confirm", async (req, res) => {
  const order = await findOwnOrder(req);
  const { paymentId, signature } = req.body;
  if (typeof paymentId !== "string" || !order.payment.providerOrderId || !provider.isSignatureValid(order.payment.providerOrderId, paymentId, signature)) {
    throw new ShopError("PAYMENT_NOT_VERIFIED", "This payment couldn't be verified, so the order wasn't placed.", 400);
  }
  ok(res, publicOrder(await payments.settle(order)));
});

/** The shopper closed the payment window. If they had paid after all, the order stands. */
app.post("/api/orders/:id/payment/cancel", async (req, res) => {
  ok(res, publicOrder(await payments.settle(await findOwnOrder(req), { giveUp: true })));
});

/** Possible until the store starts packing. Money paid online goes back the way it came. */
app.post("/api/orders/:id/cancel", async (req, res) => {
  const { id } = await findOwnOrder(req);
  const order = await inventory(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} });
  if (order.payment.refund === "due") {
    await payments.refund(order).then(
      () => (order.payment.refund = "sent"),
      (err) => console.error(`Refund for order ${order.id}: ${err.message}`)
    );
  }
  ok(res, publicOrder(order));
});

/** What the shopper thought of a delivered order. The store sees it. */
app.post("/api/orders/:id/feedback", async (req, res) => {
  const { id } = await findOwnOrder(req);
  const { rating, comment = "" } = req.body;
  ok(res, publicOrder(await inventory(`/orders/${encodeURIComponent(id)}/feedback`, { method: "POST", body: { rating, comment } })));
});

/** customerId is a random id kept in the shopper's browser. */
app.get("/api/orders", async (req, res) => {
  const customerId = readText(req.query.customerId, 64, "Reload the page and try again.");
  ok(res, (await ordersOf(customerId)).map(publicOrder));
});

require("./website")(app);
app.use((req, res, next) => next(new ShopError("NOT_FOUND", "Route not found.", 404)));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (!(err instanceof ShopError) && !(err.status >= 400 && err.status < 500)) console.error("Unhandled error:", err);
  const known = err instanceof ShopError;
  res.status(err.status || 500).json({
    success: false,
    data: err.data ?? null,
    error: { code: known ? err.code : "INTERNAL_ERROR", message: known ? err.message : "Something went wrong at the shop. Try again." },
  });
});

module.exports = app;
