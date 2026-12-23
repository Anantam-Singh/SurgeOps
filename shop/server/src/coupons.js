/** The shop's coupons. This is the one place to add or change them. */
const COUPONS = [
  { code: "WELCOME50", title: "₹50 off your first order", minimum: 199, amount: 50, firstOrderOnly: true },
  { code: "SAVE10", title: "10% off, up to ₹100", minimum: 499, percent: 10, upTo: 100 },
  { code: "STOCKUP150", title: "₹150 off a big shop", minimum: 1499, amount: 150 },
];

/** `{ discount }` in whole rupees, or `{ reason }` saying why the coupon doesn't apply. */
function applyCoupon(code, itemsTotal, { isFirstOrder }) {
  const coupon = COUPONS.find((c) => c.code === String(code).trim().toUpperCase());
  if (!coupon) return { reason: "That coupon code doesn't exist." };
  if (coupon.firstOrderOnly && !isFirstOrder) return { reason: `${coupon.code} is only for a first order.` };
  if (itemsTotal < coupon.minimum) return { reason: `Add items worth ₹${coupon.minimum - itemsTotal} more to use ${coupon.code}.` };
  const discount = coupon.amount ?? Math.min(coupon.upTo, Math.round((itemsTotal * coupon.percent) / 100));
  return { code: coupon.code, discount };
}

module.exports = { COUPONS, applyCoupon };
