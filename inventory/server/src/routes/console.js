/** The inventory console's API. */
const router = require("express").Router();
const { Types } = require("mongoose");
const { Store, Product, Stock, Movement, Order } = require("../models");
const { requireOwner, requireUser, signIn, storeFor } = require("../lib/auth");
const { ok } = require("../lib/errors");
const stock = require("../stock");
const surgeops = require("../surgeopsSync");
const { advance } = require("../fulfilment");
const workers = require("../workers");

router.post("/login", async (req, res) => ok(res, await signIn(req.body?.login, req.body?.password)));

router.use(requireUser);

const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0));

/** Everything the stock screens show, in one request. A worker gets their own store only. */
router.get("/board", async (req, res) => {
  const storeId = storeFor(req.user);
  const mine = storeId ? { storeId: new Types.ObjectId(storeId) } : {};
  const [stores, products, rows, today, open, surges, connection] = await Promise.all([
    Store.find(storeId ? { _id: storeId } : {}).sort({ name: 1 }).lean(),
    Product.find().sort({ category: 1, subCategory: 1, name: 1 }).lean(),
    Stock.find(mine, { storeId: 1, sku: 1, onHand: 1, capacity: 1, _id: 0 }).lean(),
    Order.aggregate([
      { $match: { ...mine, status: "placed", placedAt: { $gte: startOfToday() } } },
      { $group: { _id: "$storeId", orders: { $sum: 1 }, revenue: { $sum: "$total" }, units: { $sum: { $sum: "$items.qty" } } } },
    ]),
    Order.aggregate([
      { $match: { ...mine, status: "placed", stage: { $ne: "delivered" } } },
      { $group: { _id: { storeId: "$storeId", stage: "$stage" }, count: { $sum: 1 } } },
    ]),
    surgeops.getSurges(),
    surgeops.getStatus(),
  ]);
  ok(res, {
    me: req.user,
    stores,
    products,
    stock: rows,
    today: today.map(({ _id, ...sums }) => ({ storeId: _id, ...sums })),
    openOrders: open.map(({ _id, count }) => ({ ..._id, count })),
    surges: storeId ? surges.filter((s) => s.storeId === storeId) : surges,
    connection,
  });
});

router.get("/orders", async (req, res) => {
  const filter = req.query.open ? { status: "placed", stage: { $ne: "delivered" } } : { stage: { $in: ["delivered", "cancelled"] } };
  const storeId = storeFor(req.user, req.query.storeId);
  if (storeId) filter.storeId = storeId;
  ok(res, await Order.find(filter).sort({ placedAt: -1 }).limit(100).lean());
});
router.post("/orders/:id/stage", async (req, res) => ok(res, await advance(req.params.id, req.body?.stage, storeFor(req.user))));

router.get("/movements", async (req, res) => {
  const filter = {};
  const storeId = storeFor(req.user, req.query.storeId);
  if (storeId) filter.storeId = storeId;
  if (typeof req.query.sku === "string" && req.query.sku) filter.sku = req.query.sku;
  const limit = Math.min(Number(req.query.limit) || 100, 200);
  ok(res, await Movement.find(filter).sort({ at: -1, _id: -1 }).limit(limit).lean());
});

/** What a stock change is about and who made it; both come from the sign-in, not the request. */
const change = (req) => ({ ...req.body, storeId: storeFor(req.user, req.body?.storeId), by: req.user.name });

router.post("/stock/adjust", async (req, res) => ok(res, await stock.adjust(change(req))));
router.post("/stock/receive", async (req, res) => ok(res, await stock.receiveMany({ ...change(req), allowNew: req.user.role === "owner" })));

// These change every store, so they are the owner's.
router.use(requireOwner);
router.post("/products", async (req, res) => ok(res, await stock.createProduct(req.body ?? {}), 201));
router.patch("/products/:sku/price", async (req, res) => ok(res, await stock.updatePrice(req.params.sku, req.body?.unitPrice)));
router.get("/workers", async (req, res) => ok(res, await workers.list()));
router.post("/workers", async (req, res) => ok(res, await workers.add(req.body ?? {}), 201));
router.patch("/workers/:id", async (req, res) => ok(res, await workers.change(req.params.id, req.body ?? {})));
router.delete("/workers/:id", async (req, res) => ok(res, await workers.remove(req.params.id)));

module.exports = router;
