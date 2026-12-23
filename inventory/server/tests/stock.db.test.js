/** Runs against a throwaway database on the local MongoDB; skipped if there isn't one. */
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { Store, Stock, Movement, Order, Transfer } = require("../src/models");
const { seed } = require("../src/seed");
const { placeOrder } = require("../src/orders");
const { transfer } = require("../src/transfers");
const { steps, findOpen } = require("../src/payments");
const { advance, cancelByShopper, giveFeedback, refundsDue, refundSent } = require("../src/fulfilment");
const { adjust, createProduct, receiveMany } = require("../src/stock");

const HOST = process.env.TEST_MONGO_HOST || "mongodb://127.0.0.1:27017";
const customer = { id: "test-customer", name: "Asha", address: "12 Test Road" };
let key = 0;
const nextKey = () => `test-key-${++key}`;

test("stock, orders and transfers", async (t) => {
  try {
    await mongoose.connect(`${HOST}/stockroom_test_${process.pid}`, { serverSelectionTimeoutMS: 1500 });
  } catch {
    return t.skip("no local MongoDB");
  }
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await seed();
  const store = await Store.findOne({ code: "HSR" });
  const storeId = store._id;
  const level = async (sku, id = storeId) => (await Stock.findOne({ storeId: id, sku })).onHand;
  const setLevel = (sku, onHand) => Stock.updateOne({ storeId, sku }, { $set: { onHand } });
  const buy = (items, idempotencyKey = nextKey()) => placeOrder({ idempotencyKey, storeId, customer, items });

  await t.test("an order lowers stock and is recorded", async () => {
    const before = await level("BVG-COLA-500");
    const order = await buy([{ sku: "BVG-COLA-500", qty: 2 }, { sku: "BVG-COLA-500", qty: 1 }]);
    assert.equal(order.total, 120);
    assert.equal(await level("BVG-COLA-500"), before - 3);
    const sale = await Movement.findOne({ ref: order._id.toString() });
    assert.equal(sale.delta, -3);
    assert.equal(sale.balance, before - 3);
  });

  await t.test("many items can be added at once, new ones included", async () => {
    const cola = await level("BVG-COLA-500");
    const batch = {
      storeId, batchId: "delivery-1",
      lines: [{ sku: "BVG-COLA-500", units: 5 }, { sku: "BVG-COLA-500", units: 5 }, { product: { name: "Green tea", size: "100 g", category: "household", subCategory: "Tea", unitPrice: 90 }, units: 30 }],
    };
    assert.deepEqual(await receiveMany(batch), { items: 2, units: 40 });
    assert.equal(await level("BVG-COLA-500"), cola + 10);
    const tea = await Movement.findOne({ ref: "delivery-1", sku: /^GREEN-TEA-/ });
    assert.equal(await level(tea.sku), 30);
    assert.equal((await Stock.findOne({ sku: tea.sku, storeId: { $ne: storeId } })).onHand, 0, "only this store received it");
    assert.equal((await receiveMany(batch)).repeated, true);
    assert.equal(await level("BVG-COLA-500"), cola + 10);
    await assert.rejects(createProduct({ name: "green TEA", size: "100 g", category: "beverages", unitPrice: 5 }), /already in the list/);
  });

  await t.test("one bad line stops the whole delivery", async () => {
    const cola = await level("BVG-COLA-500");
    const add = (line) => receiveMany({ storeId, batchId: "delivery-2", lines: [{ sku: "BVG-COLA-500", units: 5 }, line] });
    await assert.rejects(add({ sku: "NOPE", units: 1 }));
    await assert.rejects(add({ sku: "SNK-CHIPS-90", units: 0 }));
    await assert.rejects(add({ product: { name: "Tea", category: "beverages" }, units: 1 }));
    assert.equal(await level("BVG-COLA-500"), cola);
  });

  await t.test("a repeated request sells once", async () => {
    const before = await level("SNK-CHIPS-90");
    const [a, b] = await Promise.allSettled([buy([{ sku: "SNK-CHIPS-90", qty: 1 }], "same-key-1"), buy([{ sku: "SNK-CHIPS-90", qty: 1 }], "same-key-1")]);
    assert.ok([a, b].some((r) => r.status === "fulfilled"));
    const again = await buy([{ sku: "SNK-CHIPS-90", qty: 1 }], "same-key-1");
    assert.equal(again.status, "placed");
    assert.equal(await level("SNK-CHIPS-90"), before - 1);
  });

  await t.test("if one item is short, nothing is taken", async () => {
    await setLevel("ESS-MILK-500", 1);
    const rice = await level("ESS-RICE-1K");
    const orders = await Order.countDocuments();
    await assert.rejects(buy([{ sku: "ESS-RICE-1K", qty: 2 }, { sku: "ESS-MILK-500", qty: 2 }]), (e) => {
      assert.equal(e.code, "OUT_OF_STOCK");
      assert.deepEqual(e.details, { sku: "ESS-MILK-500", available: 1 });
      return true;
    });
    assert.equal(await level("ESS-RICE-1K"), rice);
    assert.equal(await level("ESS-MILK-500"), 1);
    assert.equal(await Order.countDocuments(), orders);
  });

  await t.test("20 shoppers can't buy more than the last 5 units", async () => {
    await setLevel("ESS-EGGS-6", 5);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => buy([{ sku: "ESS-EGGS-6", qty: 1 }])));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 5);
    assert.equal(await level("ESS-EGGS-6"), 0);
  });

  await t.test("rejects bad quantities and prices", async () => {
    for (const qty of [0, -1, 1.5, 51]) await assert.rejects(buy([{ sku: "BVG-COLA-500", qty }]), { code: "VALIDATION_ERROR" });
    await assert.rejects(buy([{ sku: "BVG-COLA-500", qty: 1, unitPrice: 1000 }]), { code: "VALIDATION_ERROR" });
    await assert.rejects(buy([{ sku: "BVG-COLA-500", qty: 1, unitPrice: -5 }]), { code: "VALIDATION_ERROR" });
  });

  await t.test("a tip is added to the total", async () => {
    const tipped = (tip) => placeOrder({ idempotencyKey: nextKey(), storeId, customer, items: [{ sku: "BVG-COLA-500", qty: 1 }], tip, etaMinutes: 12 });
    const order = await tipped(20);
    assert.deepEqual([order.total, order.tip, order.etaMinutes], [order.items[0].unitPrice + 20, 20, 12]);
    for (const bad of [-5, 0.5, 501, "20"]) await assert.rejects(tipped(bad), { code: "VALIDATION_ERROR" });
  });

  const holdForPayment = (sku, qty) =>
    placeOrder({ idempotencyKey: nextKey(), storeId, customer, items: [{ sku, qty }], paymentMethod: "online" });

  await t.test("an online order holds stock and is a sale only once it is paid", async () => {
    const before = await level("SNK-CHOC-50");
    const order = await holdForPayment("SNK-CHOC-50", 2);
    assert.equal(order.status, "awaiting_payment");
    assert.equal(await level("SNK-CHOC-50"), before - 2);
    await steps.attach(order._id, { providerOrderId: "order_1" });
    assert.equal((await steps.attach(order._id, { providerOrderId: "order_2" })).payment.providerOrderId, "order_1");
    await steps.claim(order._id);
    await assert.rejects(steps.cancel(order._id), { code: "WRONG_STATE" });
    await assert.rejects(steps.paid(order._id, { paymentId: "pay_1", paidWith: { $gt: "" } }), { code: "VALIDATION_ERROR" });
    assert.equal((await steps.paid(order._id, { paymentId: "pay_1", paidWith: "upi" })).payment.paidWith, "upi");
    assert.equal((await steps.paid(order._id, { paymentId: "pay_1" })).status, "placed");
    assert.equal(await level("SNK-CHOC-50"), before - 2);
  });

  await t.test("cancelling an unpaid order returns the stock once, and it can't be paid after", async () => {
    const before = await level("SNK-CHOC-50");
    const order = await holdForPayment("SNK-CHOC-50", 3);
    await Promise.all([steps.cancel(order._id), steps.cancel(order._id)]);
    assert.equal(await level("SNK-CHOC-50"), before);
    await assert.rejects(steps.paid(order._id, { paymentId: "pay_2" }), { code: "WRONG_STATE" });
    await assert.rejects(steps.claim(order._id), { code: "WRONG_STATE" });
    assert.equal((await findOpen()).length, 0);
  });

  await t.test("an order moves through its stages one at a time", async () => {
    const order = await buy([{ sku: "BVG-LIME-500", qty: 1 }]);
    await assert.rejects(advance(order._id, "delivered"), { code: "WRONG_STAGE" });
    const clicks = await Promise.allSettled([advance(order._id, "packing"), advance(order._id, "packing")]);
    assert.equal(clicks.filter((c) => c.status === "fulfilled").length, 1);
    await advance(order._id, "on_the_way");
    const done = await advance(order._id, "delivered");
    assert.equal(done.stage, "delivered");
    await assert.rejects(giveFeedback(order._id, { rating: 6 }), { code: "VALIDATION_ERROR" });
    assert.equal((await giveFeedback(order._id, { rating: 5, comment: " Fast " })).feedback.comment, "Fast");
    await assert.rejects(giveFeedback((await buy([{ sku: "BVG-LIME-500", qty: 1 }]))._id, { rating: 5 }), { code: "TOO_EARLY" });
    assert.ok(done.stageTimes.get("packing") <= done.stageTimes.get("delivered"));
  });

  await t.test("a shopper can cancel until packing starts, and is refunded once", async () => {
    const before = await level("SNK-COOKIE-120");
    const cash = await buy([{ sku: "SNK-COOKIE-120", qty: 2 }]);
    await Promise.all([cancelByShopper(cash._id), cancelByShopper(cash._id)]);
    assert.equal(await level("SNK-COOKIE-120"), before);
    assert.equal((await refundsDue()).length, 0);

    const online = await holdForPayment("SNK-COOKIE-120", 1);
    await steps.paid(online._id, { paymentId: "pay_9" });
    await cancelByShopper(online._id);
    assert.deepEqual((await refundsDue()).map((o) => o.payment.paymentId), ["pay_9"]);
    assert.ok(await refundSent(online._id));
    assert.equal(await refundSent(online._id), null);

    const packed = await buy([{ sku: "SNK-COOKIE-120", qty: 1 }]);
    await advance(packed._id, "packing");
    await assert.rejects(cancelByShopper(packed._id), { code: "TOO_LATE" });
  });

  await t.test("a coupon lowers the total but never below zero", async () => {
    const order = (coupon) => placeOrder({ idempotencyKey: nextKey(), storeId, customer, items: [{ sku: "BVG-COLA-500", qty: 3 }], coupon });
    assert.equal((await order({ code: "X", discount: 20 })).total, 100);
    for (const discount of [120, -5, "abc"]) await assert.rejects(order({ code: "X", discount }), { code: "VALIDATION_ERROR" });
  });

  await t.test("a transfer moves stock between stores once", async () => {
    const krm = (await Store.findOne({ code: "KRM" }))._id;
    const sum = async (id) => (await Stock.find({ storeId: id, sku: /^BVG/ })).reduce((s, r) => s + r.onHand, 0);
    const [from, to] = [await sum(storeId), await sum(krm)];
    const args = { ref: "rec-1", fromStoreId: storeId, toStoreId: krm, category: "beverages", units: 105 };
    assert.equal((await transfer(args)).movedUnits, 105);
    assert.equal((await transfer(args)).movedUnits, 105);
    assert.equal(await sum(storeId), from - 105);
    assert.equal(await sum(krm), to + 105);
    assert.equal(await Transfer.countDocuments(), 1);
  });

  await t.test("manual changes: received, written off, counted", async () => {
    await setLevel("BVG-WATER-1L", 10);
    const change = (action, units) => adjust({ storeId, sku: "BVG-WATER-1L", action, units });
    assert.equal((await change("received", 5)).onHand, 15);
    assert.equal((await change("written_off", 3)).onHand, 12);
    await assert.rejects(change("written_off", 13), { code: "NOT_ENOUGH_STOCK" });
    assert.equal((await change("counted", 0)).onHand, 0);
    await assert.rejects(change("stolen", 1), { code: "VALIDATION_ERROR" });
  });
});
