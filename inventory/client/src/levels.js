/** What is on the shelves of one store, and what is running low there. */
export function shelvesOf(board, store) {
  const products = new Map(board.products.map((p) => [p.sku, p]));
  return board.stock
    .filter((s) => s.storeId === store._id && products.has(s.sku))
    .map((s) => ({ ...s, product: products.get(s.sku), low: s.onHand < Math.floor((s.capacity * store.reorderBufferPct) / 100) || s.onHand === 0 }))
    .sort((a, b) => a.product.category.localeCompare(b.product.category) || a.product.subCategory.localeCompare(b.product.subCategory) || a.product.name.localeCompare(b.product.name));
}
export const ordersOf = (board, store, stage) => board.openOrders.find((o) => o.storeId === store._id && o.stage === stage)?.count ?? 0;
