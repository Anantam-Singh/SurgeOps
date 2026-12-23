/** Who can see and change what, through the real API. Needs a local MongoDB; skipped without one. */
process.env.JWT_SECRET = "test-secret";
process.env.INTEGRATION_KEY = "test-key";
process.env.ADMIN_EMAIL = "owner@example.test";
process.env.ADMIN_PASSWORD = "owner-password";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const app = require("../src/app");
const { Store, Stock, Movement, Order } = require("../src/models");
const { placeOrder } = require("../src/orders");
const { seedOnce } = require("../src/seed");

const HOST = process.env.TEST_MONGO_HOST || "mongodb://127.0.0.1:27017";

test("owners see every store, workers only theirs", async (t) => {
  try {
    await mongoose.connect(`${HOST}/stockroom_access_${process.pid}`, { serverSelectionTimeoutMS: 1500 });
  } catch {
    return t.skip("no local MongoDB");
  }
  assert.equal(await seedOnce(), true);
  assert.equal(await seedOnce(), false); // a published Stockroom restarts often
  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const call = async (path, { token, method = "GET", body } = {}) => {
    const res = await fetch(`http://localhost:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    });
    const json = await res.json();
    return { status: res.status, data: json.data, code: json.error?.code };
  };
  const signIn = async (login, password) => call("/login", { method: "POST", body: { login, password } });
  const hsr = (await Store.findOne({ code: "HSR" }))._id.toString();
  const krm = (await Store.findOne({ code: "KRM" }))._id.toString();
  const order = (storeId, n) => placeOrder({ idempotencyKey: `access-key-${n}`, storeId, customer: { id: "c1", name: "Asha", address: "12 Test Road" }, items: [{ sku: "BVG-COLA-500", qty: 1 }] });
  const [mine, other] = [await order(hsr, 1), await order(krm, 2)];

  const owner = (await signIn("Owner@example.test", "owner-password")).data.token;
  const added = await call("/workers", { token: owner, method: "POST", body: { name: "Ravi", login: "Ravi", password: "ravi-password", storeId: hsr } });
  assert.equal(added.status, 201);
  const worker = (await signIn("ravi", "ravi-password")).data.token;

  await t.test("the owner sees all stores and the workers, never their passwords", async () => {
    assert.equal((await call("/board", { token: owner })).data.stores.length, 6);
    assert.deepEqual(Object.keys((await call("/workers", { token: owner })).data[0]).sort(), ["_id", "login", "name", "storeId"]);
  });

  await t.test("a worker's screens hold one store", async () => {
    const { data } = await call("/board", { token: worker });
    assert.deepEqual(data.stores.map((s) => s._id), [hsr]);
    assert.ok(data.stock.length > 0 && data.stock.every((s) => s.storeId === hsr));
    assert.ok([...data.openOrders, ...data.today].every((x) => x.storeId === hsr));
    assert.deepEqual((await call("/orders?open=1", { token: worker })).data.map((o) => o._id), [mine._id.toString()]);
    assert.ok((await call("/movements", { token: worker })).data.every((m) => m.storeId === hsr));
  });

  await t.test("asking for another store is refused", async () => {
    assert.equal((await call(`/orders?storeId=${krm}`, { token: worker })).status, 403);
    assert.equal((await call(`/movements?storeId=${krm}`, { token: worker })).status, 403);
    const before = (await Stock.findOne({ storeId: krm, sku: "BVG-COLA-500" })).onHand;
    assert.equal((await call("/stock/adjust", { token: worker, method: "POST", body: { storeId: krm, sku: "BVG-COLA-500", action: "received", units: 5 } })).status, 403);
    assert.equal((await call("/stock/receive", { token: worker, method: "POST", body: { storeId: krm, batchId: "batch-0001", lines: [{ sku: "BVG-COLA-500", units: 5 }] } })).status, 403);
    assert.equal((await Stock.findOne({ storeId: krm, sku: "BVG-COLA-500" })).onHand, before);
    assert.equal((await call(`/orders/${other._id}/stage`, { token: worker, method: "POST", body: { stage: "packing" } })).status, 404);
    assert.equal((await Order.findById(other._id)).stage, "received");
  });

  await t.test("a worker runs their own store, under their name", async () => {
    assert.equal((await call(`/orders/${mine._id}/stage`, { token: worker, method: "POST", body: { stage: "packing" } })).status, 200);
    assert.equal((await call("/stock/adjust", { token: worker, method: "POST", body: { storeId: hsr, sku: "BVG-COLA-500", action: "received", units: 5, by: "Someone else" } })).status, 200);
    assert.equal((await Movement.findOne({ type: "received" }).sort({ at: -1 })).by, "Ravi");
  });

  await t.test("products, prices and workers are the owner's", async () => {
    const send = (path, method, body) => call(path, { token: worker, method, body });
    const product = { name: "Green tea", category: "beverages", unitPrice: 90 };
    assert.equal((await send("/products", "POST", product)).status, 403);
    assert.equal((await send("/stock/receive", "POST", { storeId: hsr, batchId: "batch-0002", lines: [{ product, units: 5 }] })).status, 403);
    assert.equal((await send("/products/BVG-COLA-500/price", "PATCH", { unitPrice: 1 })).status, 403);
    assert.equal((await send("/workers", "GET")).status, 403);
    assert.equal((await send(`/workers/${added.data._id}`, "PATCH", { storeId: krm })).status, 403);
  });

  await t.test("a new store, a new password and removal count at once", async () => {
    const change = (method, body) => call(`/workers/${added.data._id}`, { token: owner, method, body });
    await change("PATCH", { storeId: krm });
    assert.deepEqual((await call("/board", { token: worker })).data.stores.map((s) => s._id), [krm]);
    await change("PATCH", { password: "another-password" });
    assert.equal((await call("/board", { token: worker })).status, 401);
    const again = (await signIn("ravi", "another-password")).data.token;
    await change("DELETE");
    assert.equal((await call("/board", { token: again })).status, 401);
    assert.equal((await signIn("ravi", "another-password")).status, 401);
  });

  await t.test("no sign-in, no data; too many wrong passwords wait", async () => {
    assert.equal((await call("/board")).status, 401);
    for (let i = 0; i < 8; i++) assert.equal((await signIn("nobody", "wrong")).code, "INVALID_CREDENTIALS");
    assert.equal((await signIn("nobody", "wrong")).status, 429);
  });
});
