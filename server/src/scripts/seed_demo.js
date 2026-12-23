/**
 * seed_demo.js — `npm run demo:data`
 *
 * Loads a demo-ready dataset into ONE account (the demo account by default) and
 * leaves every other account in the database alone. Re-run it right before a
 * demo: history always ends "now" and the live surges below are fresh.
 *
 * What it does, for the six stores listed in STORES (matched by name within
 * the account; created if missing):
 *   1. Deletes those stores' existing orders, surge alerts and transfer
 *      recommendations (only those stores), and resets their stock levels.
 *   2. Writes three weeks of order history made from real supermarket baskets
 *      (data/grocery-history/README.md says where they come from).
 *   3. Adds made-up live surges on top: a sharp beverages spike at Koramangala
 *      (match night), a snacks surge building over two hours at Indiranagar,
 *      and a smaller two-hour essentials rise at Electronic City.
 *   4. Trains the demand-forecast model and runs surge detection, so alerts
 *      and transfer suggestions are waiting on the dashboard.
 *
 * Usage:  npm run demo:data [-- --email=someone@example.com]
 * The demo account is created if missing; any other account must already exist
 * (sign up in the app). Existing passwords are never touched.
 */

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");

const User = require("../modules/users/user.model");
const Area = require("../modules/areas/area.model");
const Order = require("../modules/orders/order.model");
const Product = require("../modules/products/product.model");
const SurgeAlert = require("../modules/surges/surgeAlert.model");
const Recommendation = require("../modules/recommendations/recommendation.model");
const { hashPassword } = require("../modules/auth/password");
const { PRODUCTS, HISTORY_DAYS, loadHistory } = require("../../data/grocery-history");

const HOUR = 60 * 60 * 1000;

// Same throwaway local identity as seed.js.
const DEMO_EMAIL = "demo@surgeops.local";
const DEMO_PASSWORD = "surgeops-demo";

const emailArg = process.argv.find((a) => a.startsWith("--email="));
const EMAIL = emailArg ? emailArg.slice("--email=".length).trim().toLowerCase() : DEMO_EMAIL;

const CATEGORIES = [...new Set(PRODUCTS.map((p) => p.category))];

// code: the store's name in the order history.
// stock: [current, max] units per category. Each surging store is already
// below its 15% reorder buffer in the surging category (the surge drained it),
// so the transfer covers a real gap; the other stores hold surplus to send.
const STORES = [
  {
    code: "KRM", name: "Koramangala Hub", coordinates: [77.6245, 12.9352], sensitivity: "high",
    stock: { beverages: [120, 1500], snacks: [820, 1200], essentials: [900, 1300], produce: [610, 800], household: [540, 700] },
  },
  {
    code: "IND", name: "Indiranagar Hub", coordinates: [77.6408, 12.9784], sensitivity: "medium",
    stock: { beverages: [1050, 1500], snacks: [90, 1200], essentials: [880, 1300], produce: [590, 800], household: [520, 700] },
  },
  {
    code: "HSR", name: "HSR Layout Hub", coordinates: [77.6412, 12.9121], sensitivity: "medium",
    stock: { beverages: [1320, 1500], snacks: [1010, 1200], essentials: [1100, 1300], produce: [640, 800], household: [560, 700] },
  },
  {
    code: "JAY", name: "Jayanagar Hub", coordinates: [77.5838, 12.925], sensitivity: "medium",
    stock: { beverages: [1240, 1500], snacks: [990, 1200], essentials: [1150, 1300], produce: [620, 800], household: [550, 700] },
  },
  {
    code: "WHF", name: "Whitefield Hub", coordinates: [77.7499, 12.9698], sensitivity: "medium",
    stock: { beverages: [1100, 1500], snacks: [930, 1200], essentials: [1020, 1300], produce: [600, 800], household: [530, 700] },
  },
  {
    code: "ELC", name: "Electronic City Hub", coordinates: [77.677, 12.8452], sensitivity: "medium",
    stock: { beverages: [1180, 1500], snacks: [980, 1200], essentials: [110, 1300], produce: [570, 800], household: [510, 700] },
  },
];

// Live surges at the end of the history, as extra units on top of normal
// demand in each listed hour: the largest of extraFactor × normal, sigmas ×
// the hour's normal random variation, and floor. Sized relative to the
// store's own normal level so they behave the same at any time of day.
//  - Koramangala: a sharp one-hour spike (confirmed by the latest hour).
//  - Indiranagar: a surge building over two hours.
//  - Electronic City: a smaller rise; each hour alone is borderline (~2.4σ),
//    so it is usually confirmed by the detector's two-hour check.
const LIVE_SURGES = [
  { store: "Koramangala Hub", category: "beverages", hoursAgo: [0], minutes: 45, extraFactor: 2.5, sigmas: 6, floor: 12, tags: ["match-night"] },
  { store: "Indiranagar Hub", category: "snacks", hoursAgo: [1, 0], minutes: 60, extraFactor: 1.2, sigmas: 3.5, floor: 10, tags: ["house-party"] },
  { store: "Electronic City Hub", category: "essentials", hoursAgo: [1, 0], minutes: 60, extraFactor: 0.7, sigmas: 2.4, floor: 8, tags: ["office-event"] },
];
// Matches the detector's noise model (engine/velocity.js calculateSurgeZScore).
const sigmaOf = (normal) => Math.sqrt((1 + Math.PI / 10) * Math.max(normal, 1));

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * Turns per-category unit counts for a live surge into orders: lines of 1–3
 * units, grouped into baskets of 1–3 lines at random minutes in the window.
 */
function packOrders(areaId, unitsByCategory, windowStart, windowMs, { tags, productsByCategory }) {
  const lines = [];
  for (const [category, units] of Object.entries(unitsByCategory)) {
    let left = units;
    while (left > 0) {
      const qty = Math.min(left, 1 + Math.floor(Math.random() * 3));
      const product = pick(productsByCategory[category]);
      lines.push({ sku: product.sku, qty, category, price: product.unitPrice });
      left -= qty;
    }
  }
  for (let i = lines.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [lines[i], lines[j]] = [lines[j], lines[i]];
  }

  const orders = [];
  while (lines.length) {
    const basket = lines.splice(0, 1 + Math.floor(Math.random() * 3));
    orders.push({
      areaId,
      items: basket.map(({ sku, qty, category }) => ({ sku, qty, category })),
      totalAmount: basket.reduce((sum, l) => sum + l.qty * l.price, 0),
      status: "confirmed",
      eventTags: tags,
      // Strictly inside the window, never on its edges.
      placedAt: new Date(windowStart + 1000 + Math.floor(Math.random() * (windowMs - 2000))),
    });
  }
  return orders;
}

async function upsertStores(ownerId) {
  const areas = [];
  for (const store of STORES) {
    const categoryStock = Object.fromEntries(
      Object.entries(store.stock).map(([cat, [currentUnits, maxUnits]]) => [cat, { currentUnits, maxUnits }])
    );
    const maxUnits = Object.values(store.stock).reduce((s, [, max]) => s + max, 0);
    const currentUnits = Object.values(store.stock).reduce((s, [cur]) => s + cur, 0);
    const area = await Area.findOneAndUpdate(
      { ownerId, name: store.name },
      {
        $set: {
          ownerId,
          name: store.name,
          city: "Bengaluru",
          geo: { type: "Point", coordinates: store.coordinates },
          capacity: { maxUnits, currentUnits, reorderBufferPct: 15 },
          categoryStock,
          "config.surgeSensitivity": store.sensitivity,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
    areas.push(area);
  }
  return areas;
}

async function clearStoreData(areaIds) {
  const alerts = await SurgeAlert.find({ areaId: { $in: areaIds } }, { _id: 1 }).lean();
  const alertIds = alerts.map((a) => a._id.toString());
  const [orders, alertsDel, recs] = await Promise.all([
    Order.deleteMany({ areaId: { $in: areaIds } }),
    SurgeAlert.deleteMany({ areaId: { $in: areaIds } }),
    Recommendation.deleteMany({
      $or: [{ alertId: { $in: alertIds } }, { targetAreaId: { $in: areaIds } }, { sourceAreaId: { $in: areaIds } }],
    }),
  ]);
  return { orders: orders.deletedCount, alerts: alertsDel.deletedCount, recommendations: recs.deletedCount };
}

/** Average units per category in the same clock hour on earlier days. */
function normalUnits(history, category, hoursAgo, now) {
  const end = now - hoursAgo * HOUR;
  let units = 0;
  for (let day = 1; day < HISTORY_DAYS; day++) {
    const dayEnd = end - day * 24 * HOUR;
    for (const order of history) {
      if (order.placedAt < dayEnd - HOUR || order.placedAt >= dayEnd) continue;
      for (const item of order.items) if (item.category === category) units += item.qty;
    }
  }
  return units / (HISTORY_DAYS - 1);
}

function buildOrders(areas, products, now, liveSurges = LIVE_SURGES) {
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const productsByCategory = Object.fromEntries(CATEGORIES.map((c) => [c, products.filter((p) => p.category === c)]));
  const areaIdByCode = new Map(areas.map((a) => [STORES.find((s) => s.name === a.name).code, a._id.toString()]));

  const orders = loadHistory(new Date(now)).map(({ store, placedAt, items }) => ({
    areaId: areaIdByCode.get(store),
    items: items.map(({ sku, qty }) => ({ sku, qty, category: bySku.get(sku).category })),
    totalAmount: items.reduce((sum, { sku, qty }) => sum + qty * bySku.get(sku).unitPrice, 0),
    status: "confirmed",
    eventTags: ["demo"],
    placedAt,
  }));

  const surgeExtra = new Map(); // "store, category" -> units added
  const surgeOrders = liveSurges.flatMap((surge) => {
    const areaId = areaIdByCode.get(STORES.find((s) => s.name === surge.store).code);
    const history = orders.filter((o) => o.areaId === areaId);
    return surge.hoursAgo.flatMap((hoursAgo) => {
      const normal = normalUnits(history, surge.category, hoursAgo, now);
      const extra = Math.round(Math.max(surge.extraFactor * normal, surge.sigmas * sigmaOf(normal), surge.floor));
      const key = `${surge.store}, ${surge.category}`;
      surgeExtra.set(key, (surgeExtra.get(key) || 0) + extra);
      const windowMs = surge.minutes * 60 * 1000;
      const start = now - hoursAgo * HOUR - windowMs; // the last `minutes` of that hour
      return packOrders(areaId, { [surge.category]: extra }, start, windowMs, { tags: ["demo", ...surge.tags], productsByCategory });
    });
  });
  return { orders: [...orders, ...surgeOrders], surgeExtra };
}

/** Shared product catalogue: creates any missing SKUs, never overwrites existing ones. */
async function addProducts() {
  await Product.bulkWrite(
    PRODUCTS.map((product) => ({ updateOne: { filter: { sku: product.sku }, update: { $setOnInsert: product }, upsert: true } }))
  );
  return Product.find({ sku: { $in: PRODUCTS.map((p) => p.sku) } }).lean();
}

async function run() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set (server/.env)");
  await mongoose.connect(process.env.MONGO_URI);

  let user = await User.findOne({ email: EMAIL });
  if (!user && EMAIL === DEMO_EMAIL) {
    user = await User.create({
      provider: "email",
      providerId: DEMO_EMAIL,
      email: DEMO_EMAIL,
      name: "Demo Account",
      passwordHash: await hashPassword(DEMO_PASSWORD),
    });
    console.log(`Demo account created: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  }
  if (!user) throw new Error(`No account with email ${EMAIL}. Sign up in the app (or run npm run seed) first.`);
  const ownerId = user._id.toString();
  console.log(`Loading demo data for ${user.name || EMAIL}`);

  const products = await addProducts();

  const areas = await upsertStores(ownerId);
  const areaIds = areas.map((a) => a._id.toString());
  const cleared = await clearStoreData(areaIds);
  console.log(`Stores ready: ${areas.map((a) => a.name).join(", ")}`);
  console.log(`Cleared previous data: ${cleared.orders} orders, ${cleared.alerts} alerts, ${cleared.recommendations} transfer suggestions`);

  const now = Date.now();
  const { orders, surgeExtra } = buildOrders(areas, products, now);
  for (let i = 0; i < orders.length; i += 5000) {
    await Order.insertMany(orders.slice(i, i + 5000), { ordered: false });
  }
  console.log(`Inserted ${orders.length.toLocaleString()} orders (${HISTORY_DAYS} days of real baskets)`);
  for (const [key, units] of surgeExtra) console.log(`  live surge: ${key} (+${units} units)`);

  // Same pipeline the server runs: train the forecaster, then detect surges.
  // Detection opens alerts, and each alert's "surge.detected" hook creates a
  // transfer suggestion (with an ML forecast, since the model is trained here).
  require("../modules/recommendations/recommendation.service"); // registers the hook
  const demandForecastModel = require("../engine/ml/demandForecastModel");
  const surgeService = require("../modules/surges/surge.service");

  const status = await demandForecastModel.trainFromDatabase();
  console.log(`Forecast model trained on ${status.sampleCount} samples`);

  const alerts = await surgeService.runManualDetection({}, ownerId);
  const recs = await Recommendation.countDocuments({ targetAreaId: { $in: areaIds }, status: "suggested" });
  console.log(`Surge detection: ${alerts.length} alert(s) open, ${recs} transfer suggestion(s)`);
  for (const alert of alerts) {
    const area = areas.find((a) => a._id.toString() === alert.areaId.toString());
    console.log(`  ${area?.name} · ${alert.category}: +${Math.round(alert.surgePercentage)}% (${alert.severity})`);
  }

  await mongoose.disconnect();
  console.log("\nDone. Open the dashboard (sign in as the demo account) and click Retrain model");
  console.log("so the running server's model also learns from this data.");
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error("Demo data failed:", err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

// For offline checks of what the generated data makes the detector do, and for firstStart.js.
module.exports = { STORES, LIVE_SURGES, PRODUCTS, CATEGORIES, buildOrders, addProducts, upsertStores };
