import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { distance, searchProducts } from "../src/matching.js";

// products.json is Stockroom's demo catalogue (its server/src/seed.js).
const require = createRequire(import.meta.url);
const goesWith = require("../../server/data/bought-together.json");
const products = require("./products.json").map((p) => ({ ...p, available: 10, goesWith: goesWith[p.sku] ?? [] }));
const top = (q) => searchProducts(products, q).matches[0]?.name;

const EXPECTED = {
  // exactly, partly, plural
  milk: "Toned milk", eggs: "Eggs", egg: "Eggs", rice: "Sona masoori rice", "orange juice": "Orange juice", tomatoes: "Tomato", potatoes: "Potato", carrots: "Carrot", tooth: "Toothpaste", sham: "Shampoo", "masala chips": "Masala chips", chocolate: "Milk chocolate", water: "Drinking water", "cold coffee": "Cold coffee", ban: "Banana",
  // typos
  mlik: "Toned milk", tomatoe: "Tomato", shampo: "Shampoo", detergant: "Laundry detergent", choclate: "Milk chocolate", bannana: "Banana", cucmber: "Cucumber", nodles: "Instant noodles", buter: "Salted butter", biscits: "Butter cookies", cheese: "Cheese slices", chese: "Cheese slices",
  // other names
  doodh: "Toned milk", dahi: "Curd", yogurt: "Curd", anda: "Eggs", chawal: "Sona masoori rice", pyaaz: "Onion", kela: "Banana", nimbu: "Lemon", maggi: "Instant noodles", coke: "Cola", sabun: "Bath soap", paani: "Drinking water", chini: "Sugar", flour: "Whole wheat atta", trash: "Garbage bags", colgate: "Toothpaste", daal: "Toor dal",
  // as spoken
  "show me some milk": "Toned milk", "i want to buy bread": "Bread loaf", "Doodh chahiye.": "Toned milk", "search for potato chips": "Salted potato chips",
};

test("the first result is what was meant", () => {
  assert.equal(products.length, 45);
  const wrong = Object.entries(EXPECTED).filter(([q, name]) => top(q) !== name).map(([q, name]) => `${q}: wanted ${name}, got ${top(q)}`);
  assert.deepEqual(wrong, []);
});

test("a category's name finds everything in it", () => {
  const count = (c) => products.filter((p) => p.category === c || p.subCategory === c).length;
  for (const [query, c] of [["snacks", "snacks"], ["fruit", "Fruit"], ["vegetables", "Vegetables"], ["dairy", "Dairy and eggs"], ["household", "household"]]) {
    const { matches } = searchProducts(products, query);
    assert.equal(matches.length, count(c), query);
    assert.ok(matches.every((p) => p.category === c || p.subCategory === c), query);
  }
});

test("related items follow the matches and never repeat them", () => {
  const { matches, related } = searchProducts(products, "milk");
  assert.equal(matches[0].name, "Toned milk");
  assert.ok(related.some((p) => p.name === "Curd"), "from the same aisle");
  assert.ok(related.length > 3);
  assert.ok(related.every((p) => !matches.includes(p)));
});

test("words that fit only some products still show what is close", () => {
  const { matches, related } = searchProducts(products, "masala dosa");
  assert.equal(matches.length, 0);
  assert.ok(related.some((p) => p.name === "Masala chips"));
});

test("a dish we don't sell shows what goes into it, as related items", () => {
  const near = (query) => { const { matches, related } = searchProducts(products, query); assert.equal(matches.length, 0, query); return related.slice(0, 3).map((p) => p.name); };
  assert.deepEqual(near("pizza"), ["Pav buns", "Cheese slices", "Tomato"]);
  assert.deepEqual(near("biryani"), ["Sona masoori rice", "Onion", "Curd"]);
  assert.deepEqual(near("piza"), []); // too short to guess
  assert.deepEqual(near("chiken"), ["Eggs", "Onion", "Tomato"]);
});

test("nonsense finds nothing, and sold out items come last", () => {
  assert.deepEqual(searchProducts(products, "xqzv"), { matches: [], related: [] });
  assert.deepEqual(searchProducts(products, " ?! "), { matches: [], related: [] });
  const soldOut = products.map((p) => (p.name === "Masala chips" ? { ...p, available: 0 } : p));
  assert.equal(searchProducts(soldOut, "chips").matches.at(-1).name, "Masala chips");
});

test("a swap of two letters is one typo", () => {
  assert.equal(distance("mlik", "milk"), 1);
  assert.equal(distance("kitten", "sitting"), 3);
});
