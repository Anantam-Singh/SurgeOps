/** What a published SurgeOps sets up by itself. Needs a local MongoDB; skipped without one. */
process.env.JWT_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { ensureAccount, loadHistoryOnce } = require("../src/firstStart");
const { verifyPassword } = require("../src/modules/auth/password");
const forecast = require("../src/engine/ml/demandForecastModel");
const savedForecastRepository = require("../src/modules/ml/savedForecast.repository");
const User = require("../src/modules/users/user.model");
const Area = require("../src/modules/areas/area.model");
const Order = require("../src/modules/orders/order.model");

const HOST = process.env.TEST_MONGO_HOST || "mongodb://127.0.0.1:27017";

test("a published SurgeOps gets ready by itself", async (t) => {
  try {
    await mongoose.connect(`${HOST}/surgeops_first_start_${process.pid}`, { serverSelectionTimeoutMS: 1500 });
  } catch {
    return t.skip("no local MongoDB");
  }
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  await t.test("short and demo passwords are refused", async () => {
    for (const password of ["short", "surgeops-demo"]) {
      await assert.rejects(ensureAccount({ email: "owner@example.test", password }), /ACCOUNT_PASSWORD/);
    }
    assert.equal(await User.countDocuments(), 0);
  });

  await t.test("the account is made once, and a new setting changes its password", async () => {
    const first = await ensureAccount({ email: "owner@example.test", password: "first-password" });
    const again = await ensureAccount({ email: "owner@example.test", password: "first-password" });
    const changed = await ensureAccount({ email: "owner@example.test", password: "second-password" });
    assert.equal(again.id, first.id);
    assert.equal(changed.id, first.id);
    const { passwordHash } = await User.findById(first.id).select("+passwordHash");
    assert.equal(await verifyPassword("second-password", passwordHash), true);
    assert.equal(await verifyPassword("first-password", passwordHash), false);
  });

  await t.test("the history is loaded once, whole, even after a start that was cut short", async () => {
    const owner = (await User.findOne()).id;
    const total = await loadHistoryOnce(owner);
    assert.ok(total > 20000);
    assert.equal(await loadHistoryOnce(owner), 0);

    // Cut short: some orders are in, the mark isn't. A shopper's order came in too.
    await mongoose.connection.collection("setup").deleteMany({});
    const areaId = (await Area.findOne()).id;
    await Order.create({ areaId, items: [{ sku: "BVG-COLA-500", qty: 1, category: "beverages" }], totalAmount: 40, placedAt: new Date(), eventTags: ["inventory"] });
    const reloaded = await loadHistoryOnce(owner);
    assert.equal(await Area.countDocuments(), 6);
    assert.equal(await Order.countDocuments({ eventTags: "history" }), reloaded);
    assert.equal(await Order.countDocuments({ eventTags: "inventory" }), 1);
  });

  await t.test("a restart uses the saved forecast instead of training again", async () => {
    assert.equal(await forecast.restoreForecast(), null); // nothing saved yet
    const trained = await forecast.trainFromDatabase();
    const saved = await savedForecastRepository.find(trained.modelVersion);
    assert.equal(saved.trainedAt.getTime(), trained.lastTrainedAt.getTime());
    const restored = await forecast.restoreOrTrain();
    assert.deepEqual(restored, trained);
    assert.equal(await savedForecastRepository.find("another version"), null);
  });
});
