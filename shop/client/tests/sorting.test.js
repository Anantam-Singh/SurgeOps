import test from "node:test";
import assert from "node:assert/strict";
import { arrange, backInStock } from "../src/sorting.js";

const products = [
  { sku: "a", name: "Milk", unitPrice: 30, available: 4 },
  { sku: "b", name: "Bread", unitPrice: 45, available: 0 },
  { sku: "c", name: "Atta", unitPrice: 20, available: 9 },
];
const order = (options) => arrange(products, options).map((p) => p.sku).join("");

test("sorts without changing the store's own list", () => {
  assert.equal(order(), "abc");
  assert.equal(order({ sort: "cheap" }), "cab");
  assert.equal(order({ sort: "dear" }), "bac");
  assert.equal(order({ sort: "name", inStock: true }), "ca");
  assert.equal(order({ sort: "unknown" }), "abc");
  assert.equal(products.map((p) => p.sku).join(""), "abc");
});

test("tells about a product only once it is back at the same store", () => {
  const waiting = { a: "s1", b: "s1", c: "s2" };
  const { back, still } = backInStock(waiting, "s1", products);
  assert.deepEqual(back.map((p) => p.sku), ["a"]);
  assert.deepEqual(still, { b: "s1", c: "s2" });
});
