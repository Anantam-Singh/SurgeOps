/**
 * Keeps SurgeOps up to date: every order (once, in order, retried until it
 * arrives) and the current stock per category (the latest level always wins).
 * Selling never waits for SurgeOps; if it is down, orders queue up here.
 */
const { Store, Product, Stock, Order } = require("./models");
const { events } = require("./stock");
const { SURGEOPS_API_URL, INTEGRATION_KEY } = require("./config");

const BATCH = 50;
const FULL_SYNC_MS = 30 * 1000;
const RETRY_MS = 5 * 1000;
const SURGE_CACHE_MS = 5 * 1000;

const status = { connected: false, lastSyncAt: null, error: null };

/** Every answer (or failure to answer) from SurgeOps updates the status the console shows. */
async function call(method, path, body) {
  try {
    const data = await request(method, path, body);
    Object.assign(status, { connected: true, lastSyncAt: new Date(), error: null });
    return data;
  } catch (err) {
    const message = err.message === "fetch failed" ? "SurgeOps isn't answering" : err.message;
    if (status.error !== message) console.warn(`SurgeOps sync: ${message}`);
    Object.assign(status, { connected: false, error: message });
    throw err;
  }
}

async function request(method, path, body) {
  const res = await fetch(new URL(`/api/integrations/inventory${path}`, SURGEOPS_API_URL), {
    method,
    headers: { "Content-Type": "application/json", "x-integration-key": INTEGRATION_KEY },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error?.message || `SurgeOps answered with status ${res.status}`);
  return json.data;
}

/** Stock summed per category, which is the level SurgeOps works at. */
async function buildSnapshot() {
  const [stores, products, rows] = await Promise.all([Store.find().lean(), Product.find().lean(), Stock.find().lean()]);
  const categoryOf = new Map(products.map((p) => [p.sku, p.category]));
  const byStore = new Map(stores.map((s) => [s._id.toString(), {}]));
  for (const row of rows) {
    const totals = byStore.get(row.storeId.toString());
    const category = categoryOf.get(row.sku);
    if (!totals || !category) continue;
    totals[category] ??= { currentUnits: 0, maxUnits: 0 };
    totals[category].currentUnits += row.onHand;
    totals[category].maxUnits += row.capacity;
  }
  return {
    stores: stores.map((s) => ({
      storeId: s._id.toString(),
      name: s.name,
      city: s.city,
      coordinates: s.coordinates,
      reorderBufferPct: s.reorderBufferPct,
      surgeSensitivity: s.surgeSensitivity,
      categoryStock: byStore.get(s._id.toString()),
    })),
    products: products.map(({ sku, name, category, subCategory, unitPrice, perishable }) => ({
      sku, name, category, subCategory, unitPrice, perishable,
    })),
  };
}

async function sendOrders() {
  for (;;) {
    const orders = await Order.find({ "sync.state": "pending", status: "placed" }).sort({ placedAt: 1 }).limit(BATCH).lean();
    if (orders.length === 0) return;
    // Customer details stay here: SurgeOps only needs what sold, where and when.
    const { accepted, rejected } = await call("POST", "/orders", {
      orders: orders.map((o) => ({
        orderId: o._id.toString(),
        storeId: o.storeId.toString(),
        placedAt: o.placedAt,
        total: o.total,
        items: o.items.map(({ sku, qty, category }) => ({ sku, qty, category })),
      })),
    });
    await Order.updateMany({ _id: { $in: accepted } }, { $set: { "sync.state": "sent", "sync.error": null } });
    for (const { orderId, reason } of rejected) {
      await Order.updateOne({ _id: orderId }, { $set: { "sync.state": "failed", "sync.error": reason } });
    }
    if (accepted.length + rejected.length === 0) throw new Error("SurgeOps didn't confirm any orders");
  }
}

/** Takes back orders that were cancelled after SurgeOps had them. */
async function sendCancellations() {
  const orders = await Order.find({ "sync.state": "sent", status: "cancelled" }, { _id: 1 }).limit(BATCH).lean();
  if (orders.length === 0) return;
  const ids = orders.map((o) => o._id.toString());
  await call("POST", "/orders/cancelled", { orderIds: ids });
  await Order.updateMany({ _id: { $in: ids } }, { $set: { "sync.state": "withdrawn" } });
}

let stockIsStale = true;
let lastFullSync = 0;
let running = null;

async function flush() {
  if (stockIsStale || Date.now() - lastFullSync > FULL_SYNC_MS) {
    stockIsStale = false;
    try {
      await call("PUT", "/stock", await buildSnapshot());
      lastFullSync = Date.now();
    } catch (err) {
      stockIsStale = true;
      throw err;
    }
  }
  await sendOrders();
  await sendCancellations();
}

/** One flush at a time, so an older snapshot can never overtake a newer one. */
function sync() {
  running ??= flush()
    .catch(() => {}) // already in `status`; the next tick tries again
    .finally(() => {
      running = null;
    });
  return running;
}

function start() {
  let soon = null;
  events.on("changed", () => {
    stockIsStale = true;
    soon ??= setTimeout(async () => {
      soon = null;
      if (running) await running;
      sync();
    }, 250);
  });
  setInterval(sync, RETRY_MS);
  sync();
}

async function getStatus() {
  const [waiting, failed] = await Promise.all([
    Order.countDocuments({ "sync.state": "pending", status: "placed" }),
    Order.countDocuments({ "sync.state": "failed" }),
  ]);
  return { ...status, ordersWaiting: waiting, ordersFailed: failed };
}

let surgeCache = { at: 0, data: [] };
/** Open surges; none while SurgeOps cannot be reached. */
async function getSurges() {
  if (Date.now() - surgeCache.at > SURGE_CACHE_MS) {
    const data = await call("GET", "/surges").catch(() => null);
    surgeCache = { at: Date.now(), data: data ?? [] };
  }
  return surgeCache.data;
}

module.exports = { start, sync, getStatus, getSurges, buildSnapshot };
