/**
 * Loads the demo network: six Bengaluru stores and 45 products.
 *   npm run seed         adds whatever is missing, leaves existing stock alone
 *   npm run seed:reset   deletes ALL inventory data first, orders included
 *
 * Store names and category totals match SurgeOps' `npm run demo:data`, so the
 * first sync links each store to the one that already has order history there.
 */
const mongoose = require("mongoose");
const config = require("./config");
const models = require("./models");
const { Store, Product, Stock, Movement } = models;

const STORES = [
  { code: "KRM", name: "Koramangala Hub", coordinates: [77.6245, 12.9352], surgeSensitivity: "high", stock: { beverages: [120, 1500], snacks: [820, 1200], essentials: [900, 1300], produce: [610, 800], household: [540, 700] } },
  { code: "IND", name: "Indiranagar Hub", coordinates: [77.6408, 12.9784], stock: { beverages: [1050, 1500], snacks: [90, 1200], essentials: [880, 1300], produce: [590, 800], household: [520, 700] } },
  { code: "HSR", name: "HSR Layout Hub", coordinates: [77.6412, 12.9121], stock: { beverages: [1320, 1500], snacks: [1010, 1200], essentials: [1100, 1300], produce: [640, 800], household: [560, 700] } },
  { code: "JAY", name: "Jayanagar Hub", coordinates: [77.5838, 12.925], stock: { beverages: [1240, 1500], snacks: [990, 1200], essentials: [1150, 1300], produce: [620, 800], household: [550, 700] } },
  { code: "WHF", name: "Whitefield Hub", coordinates: [77.7499, 12.9698], stock: { beverages: [1100, 1500], snacks: [930, 1200], essentials: [1020, 1300], produce: [600, 800], household: [530, 700] } },
  { code: "ELC", name: "Electronic City Hub", coordinates: [77.677, 12.8452], stock: { beverages: [1180, 1500], snacks: [980, 1200], essentials: [110, 1300], produce: [570, 800], household: [510, 700] } },
];

const p = (sku, name, size, category, subCategory, unitPrice, shape, color, accent, perishable = false) => ({
  sku, name, size, category, subCategory, unitPrice, perishable, pack: { shape, color, accent },
});

const PRODUCTS = [
  p("BVG-COLA-500", "Cola", "500 ml", "beverages", "Cold drinks", 40, "bottle", "#4A1F1A", "#D8262F"),
  p("BVG-LIME-500", "Lime soda", "500 ml", "beverages", "Cold drinks", 40, "bottle", "#7DBB42", "#F4E04D"),
  p("BVG-ORANGE-300", "Orange fizz", "300 ml can", "beverages", "Cold drinks", 35, "can", "#F27A1A", "#FFF1D6"),
  p("BVG-JUICE-1L", "Orange juice", "1 L", "beverages", "Juices", 90, "carton", "#F6A623", "#2F7D3B"),
  p("BVG-MANGO-1L", "Mango drink", "1 L", "beverages", "Juices", 85, "carton", "#F9C22E", "#C2410C"),
  p("BVG-COCO-200", "Tender coconut water", "200 ml", "beverages", "Juices", 50, "carton", "#D7EBD3", "#2E7D5B"),
  p("BVG-WATER-1L", "Drinking water", "1 L", "beverages", "Water", 20, "bottle", "#BFE3F2", "#1F78B4"),
  p("BVG-COFFEE-250", "Cold coffee", "250 ml", "beverages", "Cold drinks", 60, "bottle", "#B98A5E", "#3B2418"),
  p("SNK-CHIPS-90", "Salted potato chips", "90 g", "snacks", "Chips", 20, "packet", "#F5C518", "#C8102E"),
  p("SNK-MASALA-90", "Masala chips", "90 g", "snacks", "Chips", 20, "packet", "#1F5FBF", "#F28C28"),
  p("SNK-NACHOS-150", "Cheese nachos", "150 g", "snacks", "Chips", 55, "packet", "#E2571E", "#FFD95A"),
  p("SNK-NAMKEEN-150", "Namkeen mix", "150 g", "snacks", "Namkeen", 45, "packet", "#C62828", "#F7E08B"),
  p("SNK-BHUJIA-200", "Aloo bhujia", "200 g", "snacks", "Namkeen", 60, "packet", "#E9A820", "#7A1F1F"),
  p("SNK-PEANUT-200", "Masala peanuts", "200 g", "snacks", "Namkeen", 50, "packet", "#A63D2F", "#F6D7A7"),
  p("SNK-COOKIE-120", "Butter cookies", "120 g", "snacks", "Biscuits", 35, "box", "#274690", "#F3D08B"),
  p("SNK-CHOC-50", "Milk chocolate", "50 g", "snacks", "Biscuits", 45, "bar", "#5B2A86", "#F2C14E"),
  p("SNK-NOODLES-280", "Instant noodles", "280 g", "snacks", "Instant food", 56, "packet", "#F2C230", "#C62828"),
  p("ESS-MILK-500", "Toned milk", "500 ml", "essentials", "Dairy and eggs", 30, "pouch", "#FFFFFF", "#2476C7", true),
  p("ESS-CURD-400", "Curd", "400 g", "essentials", "Dairy and eggs", 35, "tub", "#F4F7FA", "#2F9E8F", true),
  p("ESS-EGGS-6", "Eggs", "6 pieces", "essentials", "Dairy and eggs", 54, "eggs", "#B9A28C", "#F3E3CF", true),
  p("ESS-BUTTER-100", "Salted butter", "100 g", "essentials", "Dairy and eggs", 58, "block", "#F7D85C", "#C62828", true),
  p("ESS-CHEESE-200", "Cheese slices", "200 g", "essentials", "Dairy and eggs", 140, "block", "#F9A825", "#1F5FBF", true),
  p("ESS-BREAD-400", "Bread loaf", "400 g", "essentials", "Bakery", 45, "loaf", "#D99A4E", "#F7E7C8", true),
  p("ESS-PAV-6", "Pav buns", "6 pieces", "essentials", "Bakery", 40, "loaf", "#C9803A", "#F3D9A8", true),
  p("ESS-RICE-1K", "Sona masoori rice", "1 kg", "essentials", "Staples", 75, "sack", "#EFE6CF", "#1F7A5C"),
  p("ESS-ATTA-1K", "Whole wheat atta", "1 kg", "essentials", "Staples", 62, "sack", "#E3B778", "#A8321E"),
  p("ESS-DAL-500", "Toor dal", "500 g", "essentials", "Staples", 95, "sack", "#F2C53D", "#35682D"),
  p("ESS-SUGAR-1K", "Sugar", "1 kg", "essentials", "Staples", 50, "sack", "#F3F6FA", "#C2407A"),
  p("ESS-OIL-1L", "Sunflower oil", "1 L", "essentials", "Staples", 145, "bottle", "#F5C433", "#2F8F46"),
  p("PRD-ONION-1K", "Onion", "1 kg", "produce", "Vegetables", 42, "onion", "#B5476B", "#E9A9BD", true),
  p("PRD-POTATO-1K", "Potato", "1 kg", "produce", "Vegetables", 35, "potato", "#C99A5B", "#A87B40", true),
  p("PRD-TOMATO-500", "Tomato", "500 g", "produce", "Vegetables", 28, "tomato", "#E23D2E", "#3F8F3A", true),
  p("PRD-CARROT-500", "Carrot", "500 g", "produce", "Vegetables", 36, "carrot", "#F07F23", "#4C9A3F", true),
  p("PRD-CUCUMBER-500", "Cucumber", "500 g", "produce", "Vegetables", 30, "cucumber", "#4F9A47", "#BFE0A3", true),
  p("PRD-BANANA-6", "Banana", "6 pieces", "produce", "Fruit", 48, "banana", "#F6CF3C", "#7A5A1E", true),
  p("PRD-APPLE-4", "Apple", "4 pieces", "produce", "Fruit", 130, "apple", "#D32F2F", "#5A9A3C", true),
  p("PRD-LEMON-4", "Lemon", "4 pieces", "produce", "Fruit", 25, "lemon", "#F4D92E", "#6BA539", true),
  p("HOM-DETERGENT-1K", "Laundry detergent", "1 kg", "household", "Cleaning", 120, "pouch", "#2F6FD0", "#FFFFFF"),
  p("HOM-DISH-500", "Dishwash liquid", "500 ml", "household", "Cleaning", 105, "bottle", "#8CCB3F", "#F4E04D"),
  p("HOM-BAGS-30", "Garbage bags", "30 bags", "household", "Cleaning", 90, "roll", "#37474F", "#90A4AE"),
  p("HOM-TOWEL-2", "Kitchen towels", "2 rolls", "household", "Paper goods", 95, "roll", "#FFFFFF", "#3C9D8F"),
  p("HOM-TISSUE-4", "Toilet rolls", "4 rolls", "household", "Paper goods", 130, "roll", "#FFFFFF", "#D58BB0"),
  p("HOM-SOAP-100", "Bath soap", "100 g", "household", "Personal care", 38, "block", "#F3C6D8", "#B23A6B"),
  p("HOM-PASTE-150", "Toothpaste", "150 g", "household", "Personal care", 99, "tube", "#FFFFFF", "#D8262F"),
  p("HOM-SHAMPOO-180", "Shampoo", "180 ml", "household", "Personal care", 160, "bottle", "#5B2A86", "#E7D5F5"),
];

// Uneven on purpose, so shelves don't all look the same. Sums to 8.
const SPREAD = [1.3, 0.9, 1.1, 0.7, 1.2, 0.8, 1.05, 0.95];

/** Splits a category total across its products, exactly. */
function split(total, count) {
  let left = total;
  return Array.from({ length: count }, (_, i) => {
    const units = i === count - 1 ? left : Math.floor((total / count) * SPREAD[i % SPREAD.length]);
    left -= units;
    return units;
  });
}

async function seed({ reset = false } = {}) {
  await Promise.all(Object.values(models).map((m) => m.init()));
  if (reset) await Promise.all(Object.values(models).map((m) => m.deleteMany({})));

  for (const product of PRODUCTS) await Product.updateOne({ sku: product.sku }, { $setOnInsert: product }, { upsert: true });

  let added = 0;
  for (const { stock, ...details } of STORES) {
    const store = await Store.findOneAndUpdate(
      { code: details.code },
      { $setOnInsert: { city: "Bengaluru", ...details } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
    for (const [category, [onHand, capacity]] of Object.entries(stock)) {
      const skus = PRODUCTS.filter((x) => x.category === category).map((x) => x.sku);
      const levels = split(onHand, skus.length);
      for (const [i, sku] of skus.entries()) {
        const result = await Stock.updateOne(
          { storeId: store._id, sku },
          { $setOnInsert: { onHand: levels[i], capacity: Math.max(levels[i], Math.round(capacity / skus.length)) } },
          { upsert: true }
        );
        if (result.upsertedCount) {
          added += 1;
          await Movement.create({ storeId: store._id, sku, delta: levels[i], balance: levels[i], type: "opening" });
        }
      }
    }
  }
  return { stores: STORES.length, products: PRODUCTS.length, added };
}

/** For a published Stockroom: stores and products removed later stay removed. */
async function seedOnce() {
  const marks = mongoose.connection.collection("setup");
  if (await marks.findOne({ _id: "demo-stores" })) return false;
  await seed();
  await marks.insertOne({ _id: "demo-stores", at: new Date() });
  return true;
}

if (require.main === module) {
  config.validate(["MONGO_URI"]);
  const reset = process.argv.includes("--reset");
  mongoose
    .connect(config.MONGO_URI, { dbName: config.MONGO_DB, serverSelectionTimeoutMS: 10000 })
    .then(() => seed({ reset }))
    .then((r) => console.log(`${reset ? "Inventory reset. " : ""}${r.stores} stores, ${r.products} products, ${r.added} shelves added.`))
    .catch((err) => {
      console.error(`Seeding failed: ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = { seed, seedOnce, split, STORES, PRODUCTS };
