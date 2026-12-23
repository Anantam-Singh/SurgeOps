/**
 * What the shop does when SurgeOps reports a surge. This is the one place to
 * change the shop's behaviour.
 *
 *  maxPerOrder — so a few big baskets don't empty the shelf for everyone else
 *  priceUpPct  — slows demand while stock is moved between stores
 */
const RULES = {
  warning: { maxPerOrder: 6, priceUpPct: 0 },
  high: { maxPerOrder: 4, priceUpPct: 5 },
  critical: { maxPerOrder: 3, priceUpPct: 10 },
};

const NORMAL_MAX_PER_ORDER = 10;

/** Milk, eggs, bread and staples are limited during a surge but never cost more. */
const NEVER_RAISE_PRICE = ["essentials"];

/** Adds the price, limit and surge details that apply to a product right now. */
function applySurge(product, surges, { surgePricing = true } = {}) {
  const surge = surges.find((s) => s.category === product.category);
  const rule = surge && RULES[surge.severity];
  if (!rule) {
    return { ...product, listPrice: product.unitPrice, maxPerOrder: Math.min(NORMAL_MAX_PER_ORDER, product.available), surge: null };
  }
  const raise = surgePricing && !NEVER_RAISE_PRICE.includes(product.category) ? rule.priceUpPct : 0;
  return {
    ...product,
    listPrice: product.unitPrice,
    unitPrice: Math.round(product.unitPrice * (1 + raise / 100)),
    maxPerOrder: Math.min(rule.maxPerOrder, product.available),
    surge: {
      severity: surge.severity,
      priceUpPct: raise,
      limit: rule.maxPerOrder,
      // Among the products driving the surge, not just in the same category.
      topSeller: surge.topSkus.some((t) => t.sku === product.sku),
    },
  };
}

/**
 * Prices a cart against the current catalog. Quantities that are no longer
 * allowed are lowered, and `changes` says what was lowered and why.
 */
function quoteCart(items, products) {
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const wanted = new Map();
  for (const { sku, qty } of items) wanted.set(sku, (wanted.get(sku) ?? 0) + qty);

  const lines = [];
  const changes = [];
  for (const [sku, qty] of wanted) {
    const product = bySku.get(sku);
    if (!product || product.available === 0) {
      changes.push({ sku, qty: 0, message: `${product?.name ?? "An item"} is sold out, so it was removed.` });
      continue;
    }
    const allowed = Math.min(qty, product.maxPerOrder);
    if (allowed < qty) {
      const message =
        product.available <= allowed
          ? `Only ${allowed} of ${product.name} left.`
          : `${product.name} is limited to ${allowed} per order${product.surge ? " while demand is high" : ""}.`;
      changes.push({ sku, qty: allowed, message });
    }
    lines.push({ sku, qty: allowed, unitPrice: product.unitPrice, listPrice: product.listPrice, lineTotal: product.unitPrice * allowed });
  }
  return { lines, changes, total: lines.reduce((sum, l) => sum + l.lineTotal, 0) };
}

module.exports = { RULES, NORMAL_MAX_PER_ORDER, applySurge, quoteCart };
