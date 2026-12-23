/**
 * Sends a rush of shoppers to one store, through the same API the website uses.
 *
 *   npm run rush
 *   npm run rush -- --store=whitefield --category=snacks --orders=25
 *
 * These are real orders in the demo data: they lower stock and reach SurgeOps.
 */
const { randomUUID } = require("crypto");
const { PORT } = require("../config");

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const API = args.api || `http://localhost:${PORT}`;
const category = args.category || "beverages";
const count = Math.min(Math.max(Number(args.orders) || 20, 1), 200);

async function call(path, options) {
  const res = await fetch(API + path, { headers: { "Content-Type": "application/json" }, ...options });
  return res.json();
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function run() {
  const stores = (await call("/api/stores")).data;
  if (!stores) throw new Error("The shop isn't answering. Is it running?");
  const wanted = (args.store || "HSR").toLowerCase();
  const store = stores.find((s) => s.name.toLowerCase().includes(wanted));
  if (!store) throw new Error(`No store matches "${args.store}". Stores: ${stores.map((s) => s.name).join(", ")}`);

  console.log(`${count} shoppers buying ${category} at ${store.name}`);
  let placed = 0;
  let units = 0;
  let lastSurge;
  for (let i = 0; i < count; i++) {
    const { products } = (await call(`/api/catalog?storeId=${store.id}`)).data;
    const shelf = products.filter((p) => p.category === category && p.maxPerOrder > 0);
    if (shelf.length === 0) throw new Error(`No ${category} left at ${store.name}`);

    const surge = shelf[0].surge;
    const label = surge ? `${surge.severity}: at most ${surge.limit} each, price +${surge.priceUpPct}%` : "normal";
    if (label !== lastSurge) console.log(`  after ${placed} orders (${units} units): ${label}`);
    lastSurge = label;

    const product = pick(shelf);
    const qty = Math.min(1 + Math.floor(Math.random() * 4), product.maxPerOrder);
    const result = await call("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        storeId: store.id,
        customerId: `rush-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        name: `Shopper ${i + 1}`,
        address: `${i + 1}, Rush Street, Bengaluru`,
        location: store.coordinates,
        items: [{ sku: product.sku, qty }],
        expectedTotal: product.unitPrice * qty,
      }),
    });
    if (result.success) {
      placed += 1;
      units += qty;
    } else if (result.error.code !== "CART_CHANGED") {
      console.log(`  order refused: ${result.error.message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`Done: ${placed} orders, ${units} units.`);
}

run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
