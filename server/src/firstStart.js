/**
 * Gets a published SurgeOps ready by itself, so nobody has to run commands
 * against the online database. Does nothing unless these settings are filled in:
 *
 *   ACCOUNT_PASSWORD     makes the account INTEGRATION_ACCOUNT_EMAIL, the one
 *                        Stockroom's stores belong to. Change the setting to
 *                        change the password.
 *   START_WITH_DEMO=on   gives the six demo stores three weeks of supermarket
 *                        sales, once, so a surge can be told from a busy hour
 *                        on the first day.
 */
const mongoose = require("mongoose");
const Order = require("./modules/orders/order.model");
const userRepository = require("./modules/users/user.repository");
const { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } = require("./modules/auth/password");
const env = require("./config/env");

const HISTORY_TAG = "history";
const BATCH = 1000;

async function ensureAccount({ email, password }) {
  if (password.length < MIN_PASSWORD_LENGTH || password === "surgeops-demo") {
    throw new Error(`Choose your own ACCOUNT_PASSWORD with at least ${MIN_PASSWORD_LENGTH} characters; the demo one is in the README.`);
  }
  const user = await userRepository.findByEmailWithPassword(email);
  if (user?.passwordHash && (await verifyPassword(password, user.passwordHash))) return user;
  const passwordHash = await hashPassword(password);
  console.log(user ? "The account's password was updated." : "The account was created.");
  return user ? userRepository.setPasswordHash(user._id, passwordHash) : userRepository.createWithPassword({ email, passwordHash });
}

/** Runs once. A start that was cut short leaves no mark, so the next one begins again. */
async function loadHistoryOnce(ownerId) {
  const marks = mongoose.connection.collection("setup");
  if (await marks.findOne({ _id: "demo-history" })) return 0;

  // Only needed here, and it brings three weeks of baskets into memory.
  const { addProducts, upsertStores, buildOrders } = require("./scripts/seed_demo");
  const products = await addProducts();
  const areas = await upsertStores(ownerId);
  await Order.deleteMany({ areaId: { $in: areas.map((a) => a._id.toString()) }, eventTags: HISTORY_TAG });
  const { orders } = buildOrders(areas, products, Date.now(), []); // no made-up surges
  for (let i = 0; i < orders.length; i += BATCH) {
    await Order.insertMany(orders.slice(i, i + BATCH).map((o) => ({ ...o, eventTags: [HISTORY_TAG] })), { ordered: false, lean: true });
  }
  await marks.insertOne({ _id: "demo-history", at: new Date(), orders: orders.length });
  console.log(`Loaded ${orders.length} past orders.`);
  return orders.length;
}

async function firstStart() {
  if (!env.ACCOUNT_PASSWORD) return;
  const user = await ensureAccount({ email: env.INTEGRATION_ACCOUNT_EMAIL, password: env.ACCOUNT_PASSWORD });
  if (env.START_WITH_DEMO) await loadHistoryOnce(user._id.toString());
}

module.exports = { firstStart, ensureAccount, loadHistoryOnce };
