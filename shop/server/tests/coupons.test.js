const test = require("node:test");
const assert = require("node:assert/strict");
const { applyCoupon } = require("../src/coupons");
const returning = { isFirstOrder: false };

test("a fixed coupon, whatever the letter case", () => {
  assert.deepEqual(applyCoupon(" welcome50 ", 199, { isFirstOrder: true }), { code: "WELCOME50", discount: 50 });
});

test("a percentage coupon stops at its limit", () => {
  assert.equal(applyCoupon("SAVE10", 505, returning).discount, 51);
  assert.equal(applyCoupon("SAVE10", 5000, returning).discount, 100);
});

test("a refused coupon says why", () => {
  assert.match(applyCoupon("SAVE10", 450, returning).reason, /₹49 more/);
  assert.match(applyCoupon("WELCOME50", 900, returning).reason, /first order/);
  assert.match(applyCoupon("NOPE", 900, returning).reason, /doesn't exist/);
  assert.match(applyCoupon(undefined, 900, returning).reason, /doesn't exist/);
});
