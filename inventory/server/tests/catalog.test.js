const { existsSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { PRODUCTS } = require("../src/seed");

// Only checkable where SurgeOps is next to Stockroom, in the SurgeOps repo.
const HISTORY = path.join(__dirname, "../../../server/data/grocery-history/products.json");

test("the seeded products match the ones in SurgeOps' sales history", { skip: !existsSync(HISTORY) && "SurgeOps is not here" }, () => {
  const history = require(HISTORY);
  const pick = ({ sku, name, category, subCategory, unitPrice }) => ({ sku, name, category, subCategory, unitPrice });
  const bySku = (a, b) => a.sku.localeCompare(b.sku);
  assert.deepEqual(PRODUCTS.map(pick).sort(bySku), history.map(pick).sort(bySku));
});
