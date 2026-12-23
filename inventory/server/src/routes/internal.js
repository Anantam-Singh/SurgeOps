/** Called by the shop and SurgeOps servers, never by a browser. */
const router = require("express").Router();
const { Store, Product, Stock, Order } = require("../models");
const { requireIntegrationKey } = require("../lib/auth");
const { ok, badRequest, notFound } = require("../lib/errors");
const { placeOrder } = require("../orders");
const { transfer } = require("../transfers");
const payments = require("../payments");
const fulfilment = require("../fulfilment");

router.use(requireIntegrationKey);

const publicOrder = (o) => ({
  id: o._id.toString(),
  key: o.idempotencyKey,
  storeId: o.storeId.toString(),
  customer: { id: o.customer.id, name: o.customer.name },
  status: o.status,
  payment: { method: o.payment?.method ?? "cash", providerOrderId: o.payment?.providerOrderId ?? null, paymentId: o.payment?.paymentId ?? null, paidWith: o.payment?.paidWith ?? null, refund: o.payment?.refund ?? null },
  stage: o.stage,
  stageTimes: o.stageTimes,
  address: o.customer.address,
  location: o.customer.location ?? null,
  note: o.note,
  coupon: { code: o.coupon?.code ?? null, discount: o.coupon?.discount ?? 0 },
  tip: o.tip ?? 0,
  etaMinutes: o.etaMinutes ?? null,
  feedback: o.feedback ?? null,
  items: o.items,
  total: o.total,
  placedAt: o.placedAt,
});

router.get("/stores", async (req, res) => {
  const stores = await Store.find().sort({ name: 1 }).lean();
  ok(res, stores.map((s) => ({ id: s._id.toString(), name: s.name, city: s.city, coordinates: s.coordinates })));
});

router.get("/catalog", async (req, res) => {
  const { storeId } = req.query;
  if (!storeId) throw badRequest("storeId is required.");
  if (!(await Store.exists({ _id: storeId }))) throw notFound("Store not found.");
  const [products, rows] = await Promise.all([
    Product.find().sort({ category: 1, subCategory: 1, name: 1 }).lean(),
    Stock.find({ storeId }).lean(),
  ]);
  const onHand = new Map(rows.map((r) => [r.sku, r.onHand]));
  ok(
    res,
    products
      .filter((p) => onHand.has(p.sku))
      .map(({ sku, name, size, category, subCategory, unitPrice, pack }) => ({
        sku, name, size, category, subCategory, unitPrice, pack, available: onHand.get(sku),
      }))
  );
});

router.post("/orders", async (req, res) => ok(res, publicOrder(await placeOrder(req.body ?? {})), 201));

router.get("/orders", async (req, res) => {
  const { customerId } = req.query;
  if (typeof customerId !== "string" || !customerId) throw badRequest("customerId is required.");
  const orders = await Order.find({ "customer.id": customerId, $or: [{ status: "placed" }, { stage: "cancelled" }] }).sort({ placedAt: -1 }).limit(50);
  ok(res, orders.map(publicOrder));
});

/** Orders whose online payment isn't settled yet. */
router.get("/orders/unpaid", async (req, res) => ok(res, (await payments.findOpen()).map(publicOrder)));

/** The order a request was made for, whatever its state, or null. */
router.get("/orders/lookup", async (req, res) => {
  const { customerId, id, key } = req.query;
  if (typeof customerId !== "string" || !customerId) throw badRequest("customerId is required.");
  const wanted = typeof id === "string" ? { _id: id } : { idempotencyKey: String(key) };
  const order = await Order.findOne({ ...wanted, "customer.id": customerId });
  ok(res, order && publicOrder(order));
});

/** attach, claim, unclaim, paid or cancel: see payments.js. */
router.post("/orders/:id/payment/:step", async (req, res) => {
  const { id, step } = req.params;
  if (!Object.hasOwn(payments.steps, step)) throw notFound("Unknown payment step.");
  ok(res, publicOrder(await payments.steps[step](id, req.body ?? {})));
});

router.post("/orders/:id/cancel", async (req, res) => ok(res, publicOrder(await fulfilment.cancelByShopper(req.params.id))));
router.post("/orders/:id/feedback", async (req, res) => ok(res, publicOrder(await fulfilment.giveFeedback(req.params.id, req.body ?? {}))));
router.get("/refunds", async (req, res) => ok(res, (await fulfilment.refundsDue()).map(publicOrder)));
router.post("/orders/:id/refunded", async (req, res) => ok(res, Boolean(await fulfilment.refundSent(req.params.id))));

router.post("/transfers", async (req, res) => {
  const { movedUnits, lines } = await transfer(req.body ?? {});
  ok(res, { movedUnits, lines });
});

module.exports = router;
