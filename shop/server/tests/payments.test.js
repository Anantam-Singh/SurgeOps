/** Runs the whole shop API against stand-ins for Razorpay and Inventory. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const express = require("express");

const NEAR = [77.64, 12.913]; // a few hundred metres from s1
const SECRET = "test-secret";
const rzp = { orders: new Map(), captureFails: false, refundFails: false, down: false, refunds: [] };
const inv = { orders: new Map(), onHand: 10, next: 1 };

function razorpayStandIn() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => (rzp.down ? res.status(500).json({ error: { description: "down" } }) : next()));
  app.post("/v1/orders", (req, res) => {
    assert.equal(req.body.payment.capture, "manual");
    const order = { id: `order_${rzp.orders.size + 1}`, amount: req.body.amount, payments: [] };
    rzp.orders.set(order.id, order);
    res.json(order);
  });
  app.get("/v1/orders/:id/payments", (req, res) => res.json({ items: rzp.orders.get(req.params.id).payments }));
  app.post("/v1/payments/:id/refund", (req, res) => {
    assert.ok(req.get("X-Refund-Idempotency").length >= 10);
    if (rzp.refundFails) return res.status(500).json({});
    rzp.refunds.push(req.params.id);
    res.json({ id: "rfnd_1" });
  });
  app.post("/v1/payments/:id/capture", (req, res) => {
    const payment = [...rzp.orders.values()].flatMap((o) => o.payments).find((p) => p.id === req.params.id);
    if (rzp.captureFails || payment.status !== "authorized") return res.status(400).json({ error: { description: "cannot capture" } });
    payment.status = "captured";
    res.json(payment);
  });
  return app;
}

function inventoryStandIn() {
  const app = express();
  app.use(express.json());
  const ok = (res, data) => res.json({ success: true, data });
  const refuse = (res) => res.status(409).json({ success: false, error: { code: "WRONG_STATE", message: "wrong state" } });
  app.get("/api/internal/stores", (req, res) =>
    ok(res, [{ id: "s1", name: "HSR Layout Hub", coordinates: [77.6412, 12.9121] }, { id: "s2", name: "Koramangala Hub", coordinates: [77.6245, 12.9352] }])
  );
  app.get("/api/internal/catalog", (req, res) =>
    ok(res, [{ sku: "COLA", name: "Cola", category: "beverages", unitPrice: 40, available: inv.onHand }])
  );
  app.get("/api/internal/orders/unpaid", (req, res) =>
    ok(res, [...inv.orders.values()].filter((o) => ["awaiting_payment", "capturing"].includes(o.status)))
  );
  app.get("/api/internal/orders/lookup", ({ query }, res) =>
    ok(res, [...inv.orders.values()].find((o) => o.customer.id === query.customerId && (o.id === query.id || o.key === query.key)) ?? null)
  );
  app.get("/api/internal/orders", ({ query }, res) =>
    ok(res, [...inv.orders.values()].filter((o) => o.customer.id === query.customerId && o.status === "placed"))
  );
  app.get("/api/internal/refunds", (req, res) => ok(res, [...inv.orders.values()].filter((o) => o.payment.refund === "due")));
  app.post("/api/internal/orders/:id/cancel", ({ params }, res) => {
    const order = inv.orders.get(params.id);
    order.status = "cancelled";
    order.payment.refund = order.payment.method === "online" ? "due" : null;
    ok(res, order);
  });
  app.post("/api/internal/orders/:id/feedback", ({ params, body }, res) => ok(res, Object.assign(inv.orders.get(params.id), { feedback: body })));
  app.post("/api/internal/orders/:id/refunded", ({ params }, res) => {
    inv.orders.get(params.id).payment.refund = "sent";
    ok(res, true);
  });
  app.post("/api/internal/orders", ({ body }, res) => {
    const order = {
      id: `inv${inv.next++}`, key: body.idempotencyKey, storeId: body.storeId, customer: body.customer, items: body.items,
      total: body.items.reduce((s, i) => s + i.qty * i.unitPrice, 0) - (body.coupon?.discount ?? 0) + (body.tip ?? 0), tip: body.tip, etaMinutes: body.etaMinutes, placedAt: new Date(),
      status: body.paymentMethod === "online" ? "awaiting_payment" : "placed",
      payment: { method: body.paymentMethod, providerOrderId: null },
    };
    inv.onHand -= body.items[0].qty;
    inv.orders.set(order.id, order);
    ok(res, order);
  });
  app.post("/api/internal/orders/:id/payment/:step", ({ params, body }, res) => {
    const order = inv.orders.get(params.id);
    const open = ["awaiting_payment", "capturing"].includes(order.status);
    if (params.step === "attach") order.payment.providerOrderId = body.providerOrderId;
    if (params.step === "claim") open ? (order.status = "capturing") : (order.bad = true);
    if (params.step === "unclaim") order.status = "awaiting_payment";
    if (params.step === "paid") {
      order.status = "placed";
      Object.assign(order.payment, body);
    }
    if (params.step === "cancel") {
      if (order.status !== "awaiting_payment") return refuse(res);
      order.status = "cancelled";
      inv.onHand += order.items[0].qty;
    }
    if (order.bad) return refuse(res);
    ok(res, order);
  });
  return app;
}

const listen = (app) => new Promise((resolve) => { const server = app.listen(0, "127.0.0.1", () => resolve(server)); });
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

test("paying online", async (t) => {
  const servers = [await listen(razorpayStandIn()), await listen(inventoryStandIn())];
  Object.assign(process.env, {
    RAZORPAY_API_URL: urlOf(servers[0]), INVENTORY_API_URL: urlOf(servers[1]), SURGEOPS_API_URL: "http://127.0.0.1:9",
    RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: SECRET, INTEGRATION_KEY: "k",
  });
  const { sweep } = require("../src/payments");
  servers.push(await listen(require("../src/app")));
  t.after(() => servers.forEach((s) => { s.close(); s.closeAllConnections(); }));

  const post = async (path, body) => (await fetch(`${urlOf(servers[2])}/api${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: "c1", ...body }),
  })).json();
  let key = 0;
  const checkout = async (qty = 1, idempotencyKey = `key-${++key}`) => (await post("/orders", {
    storeId: "s1", idempotencyKey, name: "Asha", address: "12 Road", location: NEAR, items: [{ sku: "COLA", qty }], expectedTotal: 40 * qty, paymentMethod: "online",
  }));
  const pay = (order, status = "authorized", amount = order.payment.amount) => {
    const payment = { id: `pay_${order.id}`, status, amount, currency: "INR", method: "upi" };
    rzp.orders.get(order.payment.providerOrderId).payments.push(payment);
    const signature = createHmac("sha256", SECRET).update(`${order.payment.providerOrderId}|${payment.id}`).digest("hex");
    return { payment, proof: { paymentId: payment.id, signature } };
  };
  const stateOf = (order) => inv.orders.get(order.id).status;

  await t.test("the order is placed and the money captured once the payment is confirmed", async () => {
    const { data: order } = await checkout(2);
    assert.equal(order.status, "awaiting_payment");
    assert.equal(order.payment.amount, 8000);
    const { payment, proof } = pay(order);
    const { data } = await post(`/orders/${order.id}/payment/confirm`, proof);
    assert.deepEqual([data.status, data.paidWith, data.practice], ["placed", "upi", false]);
    assert.equal(payment.status, "captured");
    assert.equal((await post(`/orders/${order.id}/payment/practice`, { method: "upi" })).error.code, "NOT_FOUND"); // Razorpay is on
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, proof)).data.status, "placed");
  });

  await t.test("a forged confirmation, or another shopper's, is refused", async () => {
    const { data: order } = await checkout();
    const { proof } = pay(order);
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, { ...proof, signature: "00".repeat(32) })).error.code, "PAYMENT_NOT_VERIFIED");
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, { paymentId: proof.paymentId })).error.code, "PAYMENT_NOT_VERIFIED");
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, { ...proof, customerId: "c2" })).error.code, "NOT_FOUND");
    assert.equal(stateOf(order), "awaiting_payment");
    await sweep();
  });

  await t.test("paying the wrong amount doesn't place the order", async () => {
    const { data: order } = await checkout();
    const { proof } = pay(order, "authorized", 100);
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, proof)).data.status, "awaiting_payment");
    await post(`/orders/${order.id}/payment/cancel`);
  });

  await t.test("closing the window returns the stock, and the same cart can be paid again", async () => {
    const before = inv.onHand;
    const { data: order } = await checkout(3);
    assert.equal(inv.onHand, before - 3);
    assert.equal((await post(`/orders/${order.id}/payment/cancel`)).data.status, "cancelled");
    assert.equal(inv.onHand, before);
  });

  await t.test("closing the window after the bank approved still places the order", async () => {
    const { data: order } = await checkout();
    pay(order);
    assert.equal((await post(`/orders/${order.id}/payment/cancel`)).data.status, "placed");
  });

  await t.test("a payment that arrives after cancelling is never captured", async () => {
    const { data: order } = await checkout();
    await post(`/orders/${order.id}/payment/cancel`);
    const { payment, proof } = pay(order);
    assert.equal((await post(`/orders/${order.id}/payment/confirm`, proof)).data.status, "cancelled");
    assert.equal(payment.status, "authorized");
  });

  await t.test("a retried checkout reuses the same order", async () => {
    const [a, b] = [await checkout(1, "same"), await checkout(1, "same")];
    assert.equal(a.data.id, b.data.id);
    assert.equal(a.data.payment.providerOrderId, b.data.payment.providerOrderId);
    await post(`/orders/${a.data.id}/payment/cancel`);
  });

  await t.test("the sweep completes paid orders, retries captures and releases old ones", async () => {
    const { data: paid } = await checkout();
    const { payment } = pay(paid);
    rzp.captureFails = true;
    await sweep();
    assert.equal(stateOf(paid), "capturing");
    rzp.captureFails = false;
    await sweep();
    assert.deepEqual([stateOf(paid), payment.status], ["placed", "captured"]);

    const [{ data: old }, { data: recent }] = [await checkout(), await checkout()];
    inv.orders.get(old.id).placedAt = new Date(Date.now() - 16 * 60 * 1000);
    await sweep();
    assert.deepEqual([stateOf(old), stateOf(recent)], ["cancelled", "awaiting_payment"]);
    await post(`/orders/${recent.id}/payment/cancel`);
  });

  await t.test("cancelling a paid order refunds it, again later if Razorpay fails", async () => {
    for (const refundFails of [false, true]) {
      const { data: order } = await checkout();
      const { payment, proof } = pay(order);
      await post(`/orders/${order.id}/payment/confirm`, proof);
      rzp.refundFails = refundFails;
      assert.equal((await post(`/orders/${order.id}/cancel`)).data.refund, refundFails ? "due" : "sent");
      rzp.refundFails = false;
      await sweep();
      assert.equal(rzp.refunds.filter((id) => id === payment.id).length, 1);
    }
    assert.equal((await post(`/orders/inv1/cancel`, { customerId: "someone-else" })).error.code, "NOT_FOUND");
  });

  await t.test("coupons are checked again when the order is placed", async () => {
    const order = (couponCode, expectedTotal, customerId = "new") => post("/orders", {
      storeId: "s1", customerId, idempotencyKey: `key-${++key}`, name: "Asha", address: "12 Road", location: NEAR,
      items: [{ sku: "COLA", qty: 5 }], expectedTotal, couponCode,
    });
    inv.onHand = 10;
    assert.equal((await order("WELCOME50", 150)).data.total, 150);
    assert.equal((await order("WELCOME50", 150)).error.code, "COUPON_REFUSED"); // no longer a first order
    assert.equal((await order("SAVE10", 180, "other")).error.code, "COUPON_REFUSED"); // below the minimum
    assert.equal((await order("WELCOME50", 1, "other")).error.code, "CART_CHANGED");
  });

  await t.test("only the nearest warehouse, within 5 km, can sell to an address", async () => {
    inv.onHand = 10;
    const order = (storeId, location, extra) => post("/orders", {
      storeId, location, idempotencyKey: `key-${++key}`, name: "Asha", address: "12 Road",
      items: [{ sku: "COLA", qty: 1 }], expectedTotal: 40, ...extra,
    });
    assert.equal((await order("s1", [77.6412, 12.86])).error.code, "SERVICE_NOT_AVAILABLE"); // 5.8 km south
    assert.equal((await order("s2", NEAR)).error.code, "STORE_CHANGED");
    assert.equal((await order("s1", undefined)).error.code, "VALIDATION_ERROR");
    assert.equal((await order("s1", NEAR, { phone: "12345" })).error.code, "VALIDATION_ERROR");
    assert.equal(inv.onHand, 10, "a refused order takes nothing");
    const { data } = await order("s1", NEAR, { phone: "+91 98765 43210" });
    const stored = inv.orders.get(data.id);
    assert.deepEqual([stored.storeId, stored.customer.phone, stored.customer.location], ["s1", "9876543210", NEAR]);
    assert.equal(inv.onHand, 9);
  });

  await t.test("a tip is part of the total, and ratings reach only the shopper's own order", async () => {
    inv.onHand = 10;
    const order = (tip, expectedTotal) => post("/orders", {
      storeId: "s1", idempotencyKey: `key-${++key}`, name: "Asha", address: "12 Road", location: NEAR, items: [{ sku: "COLA", qty: 1 }], tip, expectedTotal,
    });
    const { data } = await order(20, 60);
    assert.deepEqual([data.total, data.tip, data.etaMinutes], [60, 20, 6]);
    assert.equal((await order(20, 40)).error.code, "CART_CHANGED");
    for (const bad of [-1, 2.5, 501, "20"]) assert.equal((await order(bad, 40)).error.code, "VALIDATION_ERROR");
    assert.deepEqual((await post(`/orders/${data.id}/feedback`, { rating: 4, comment: "Quick", extra: 1 })).data.feedback, { rating: 4, comment: "Quick" });
    assert.equal((await post(`/orders/${data.id}/feedback`, { rating: 1, customerId: "someone-else" })).error.code, "NOT_FOUND");
  });

  await t.test("if Razorpay is down, nothing stays reserved", async () => {
    const before = inv.onHand;
    rzp.down = true;
    assert.equal((await checkout()).error.code, "PAYMENT_UNAVAILABLE");
    rzp.down = false;
    assert.equal(inv.onHand, before);
  });
});
