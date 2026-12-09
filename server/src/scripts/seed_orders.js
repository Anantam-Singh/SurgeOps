/**
 * seed_orders.js
 * Seed a fixed number of realistic orders for one account's own areas so the
 * app has data on login and the surge detector/ML model have a baseline. Orders
 * persist in MongoDB, so this is a one-time top-up per account, not something
 * that needs re-running each session.
 *
 * Usage:
 *   npm run seed:orders -- --email=you@example.com            # 1000 orders (default)
 *   npm run seed:orders -- --email=you@example.com --count=2000
 *   npm run seed:orders -- --email=you@example.com --reset    # clear this account's orders first
 *
 * The account must already have at least one area (add an outlet in the app,
 * or run backfill-baseline). Orders spread across the last 5 days so recent
 * ones show in the dashboard's 2-day window and older ones form the baseline.
 */

const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
require("dotenv").config();
const mongoose = require("mongoose");

const User = require("../modules/users/user.model");
const Area = require("../modules/areas/area.model");
const Order = require("../modules/orders/order.model");
const { buildHistoricalOrders } = require("./lib/historicalOrders");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=")[1].trim() : null;
}

const EMAIL = (arg("email") || "").toLowerCase();
const COUNT = Math.max(1, parseInt(arg("count"), 10) || 1000);
const RESET = process.argv.includes("--reset");

async function run() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set (see server/.env.example)");
    process.exit(1);
  }
  if (!EMAIL) {
    console.error("Usage: npm run seed:orders -- --email=you@example.com [--count=1000] [--reset]");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB");

  const user = await User.findOne({ email: EMAIL });
  if (!user) {
    console.error(`No account found for ${EMAIL} — sign in once, or run migrate:dedupe-users first.`);
    process.exit(1);
  }

  const areas = await Area.find({ ownerId: user._id.toString() });
  if (areas.length === 0) {
    console.error(`${EMAIL} has no areas — add an outlet in the app first, then re-run.`);
    process.exit(1);
  }

  if (RESET) {
    const ids = areas.map((a) => a._id.toString());
    const del = await Order.deleteMany({ areaId: { $in: ids } });
    console.log(`Cleared ${del.deletedCount} existing order(s) for this account.`);
  }

  // Enough days of hourly history to comfortably exceed COUNT.
  let pool = [];
  let historyDays = 5;
  while (pool.length < COUNT && historyDays <= 60) {
    pool = areas.flatMap((area) => buildHistoricalOrders(area._id.toString(), { historyDays }));
    historyDays += 5;
  }

  // Down-sample evenly across the whole time range (not just the newest slice)
  // so the surge detector still has same-hour history on prior days to compare
  // against, while recent orders remain dense enough for the dashboard.
  pool.sort((a, b) => new Date(a.placedAt) - new Date(b.placedAt));
  let toInsert = pool;
  if (pool.length > COUNT) {
    const stride = pool.length / COUNT;
    toInsert = Array.from({ length: COUNT }, (_, i) => pool[Math.floor(i * stride)]);
  }

  await Order.insertMany(toInsert);
  console.log(`Seeded ${toInsert.length} order(s) across ${areas.length} area(s) for ${EMAIL}.`);

  await mongoose.connection.close();
}

run().catch((err) => {
  console.error("Order seeding failed:", err);
  process.exit(1);
});
