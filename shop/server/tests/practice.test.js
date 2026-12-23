const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");

/** Which provider the shop picks with these settings. A fresh process, because settings are read once. */
function chosen(env) {
  const code = 'const p = require("./src/provider"); process.stdout.write(JSON.stringify({ on: p.enabled, practice: Boolean(p.approve) }))';
  const none = { RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", CLIENT_URL: "http://localhost:3200", NODE_ENV: "", PRACTICE_PAYMENTS: "" };
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { cwd: path.join(__dirname, ".."), env: { ...process.env, ...none, ...env } }));
}

test("practice payments are only possible on this computer, without keys", () => {
  assert.deepEqual(chosen({}), { on: true, practice: true });
  const keys = { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "s" };
  assert.deepEqual(chosen(keys), { on: true, practice: false });
  for (const env of [{ NODE_ENV: "production" }, { CLIENT_URL: "https://jhatpat.example" }, { CLIENT_URL: "http://localhost.example" }, { CLIENT_URL: "nonsense" }, { PRACTICE_PAYMENTS: "off" }]) {
    assert.deepEqual(chosen(env), { on: false, practice: false }, JSON.stringify(env));
  }
});

test("a practice payment behaves like a real one", async () => {
  const practice = require("../src/practicePayments");
  const { id } = await practice.createOrder("o1", 99.5);
  const other = await practice.createOrder("o2", 10);
  assert.deepEqual(await practice.listPayments(id), []);
  assert.equal(practice.approve(id, "cash"), null);
  assert.equal(practice.approve("practice_order_unknown", "upi"), null);

  const { paymentId, signature } = practice.approve(id, "upi");
  const [payment] = await practice.listPayments(id);
  assert.deepEqual([payment.status, payment.amount, payment.currency, payment.method], ["authorized", 9950, "INR", "upi"]);
  assert.ok(practice.isSignatureValid(id, paymentId, signature));
  assert.ok(!practice.isSignatureValid(other.id, paymentId, signature));
  assert.ok(!practice.isSignatureValid(id, paymentId, undefined));
  assert.ok(!practice.isSignatureValid(id, "made-up", undefined));
  await practice.capture(payment);
  assert.equal((await practice.listPayments(id))[0].status, "captured");
  await assert.rejects(practice.listPayments("order_real"), /Put the keys back/);
});
