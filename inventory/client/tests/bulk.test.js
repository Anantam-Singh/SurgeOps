import assert from "node:assert/strict";
import { test } from "node:test";
import { readList } from "../src/bulk.js";

const products = [
  { sku: "ESS-MILK-500", name: "Toned milk", size: "500 ml" }, { sku: "SNK-CHOC-50", name: "Milk chocolate", size: "50 g" },
  { sku: "ESS-EGGS-6", name: "Eggs", size: "6 pieces" }, { sku: "BVG-COLA-500", name: "Cola", size: "500 ml" },
  { sku: "HOM-SOAP-100", name: "Bath soap", size: "100 g" }, { sku: "PRD-TOMATO-500", name: "Tomato", size: "500 g" },
];
const read = (text) => readList(text, products).map((l) => [l.product?.sku ?? null, l.units]);

test("the usual ways of writing a list", () => {
  assert.deepEqual(read("Toned milk 20\n20 x Eggs\nCola 500 ml\t24\nBVG-COLA-500,24\nBath soap - 12\nEggs: 30 pcs\nTomatoes 8\n"), [
    ["ESS-MILK-500", 20], ["ESS-EGGS-6", 20], ["BVG-COLA-500", 24], ["BVG-COLA-500", 24], ["HOM-SOAP-100", 12], ["ESS-EGGS-6", 30], ["PRD-TOMATO-500", 8],
  ]);
});

test("a heading row from a spreadsheet is skipped", () => {
  assert.deepEqual(read("Item\tQuantity\r\nEggs\t6\r\n\r\n"), [["ESS-EGGS-6", 6]]);
});

test("typos are guesses to check, and unclear names are never guessed", () => {
  const [typo, unclear, unknown, noNumber] = readList("Tonned milk 5\nmilk 5\nGreen tea 40\nEggs", products);
  assert.deepEqual([typo.product.sku, typo.sure], ["ESS-MILK-500", false]);
  assert.equal(unclear.product, null);
  assert.deepEqual([unknown.product, unknown.name, unknown.units], [null, "Green tea", 40]);
  assert.deepEqual([noNumber.product.sku, noNumber.units], ["ESS-EGGS-6", null]);
});
