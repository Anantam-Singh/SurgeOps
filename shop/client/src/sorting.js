/** Ways to order a list of products. The store's own order comes first. */
export const SORTS = {
  usual: { label: "Store order" },
  cheap: { label: "Price: low to high", by: (a, b) => a.unitPrice - b.unitPrice },
  dear: { label: "Price: high to low", by: (a, b) => b.unitPrice - a.unitPrice },
  name: { label: "Name: A to Z", by: (a, b) => a.name.localeCompare(b.name) },
};

export function arrange(products, { sort = "usual", inStock = false } = {}) {
  const shown = inStock ? products.filter((p) => p.available > 0) : products;
  const { by } = SORTS[sort] ?? SORTS.usual;
  return by ? [...shown].sort(by) : shown;
}

/**
 * `waiting` is { sku: storeId } for sold-out products a shopper asked about.
 * Returns the products that are back, and who is still waited for.
 */
export function backInStock(waiting, storeId, products) {
  const back = products.filter((p) => waiting[p.sku] === storeId && p.available > 0);
  const gone = new Set(back.map((p) => p.sku));
  return { back, still: Object.fromEntries(Object.entries(waiting).filter(([sku]) => !gone.has(sku))) };
}
