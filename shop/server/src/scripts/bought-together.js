/**
 * Works out what real shoppers put in the same basket, for "Often bought with".
 *   npm run bought-together -- [path to orders.csv.gz]
 * Reads SurgeOps' sales history (server/data/grocery-history/orders.csv.gz in
 * the SurgeOps repo, found by itself when Jhatpat sits inside it) and writes
 * data/bought-together.json: for each product, the ones that turn up next to it
 * more often than their own popularity explains.
 */
const { readFileSync, writeFileSync, mkdirSync } = require("fs");
const { gunzipSync } = require("zlib");
const path = require("path");

const HISTORY = process.argv[2] ?? path.join(__dirname, "../../../../server/data/grocery-history/orders.csv.gz");
const OUT = path.join(__dirname, "../../data/bought-together.json");
const MIN_BASKETS = 40; // fewer shared baskets than this is chance
const KEEP = 6;

const baskets = gunzipSync(readFileSync(HISTORY)).toString().trimEnd().split("\n").slice(1)
  .map((line) => line.split(",")[3].split(" ").map((item) => item.split(":")[0]));

const alone = new Map();
const pairs = new Map();
for (const skus of baskets) {
  for (const a of skus) {
    alone.set(a, (alone.get(a) ?? 0) + 1);
    for (const b of skus) if (a !== b) pairs.set(`${a} ${b}`, (pairs.get(`${a} ${b}`) ?? 0) + 1);
  }
}

const result = {};
for (const sku of [...alone.keys()].sort()) {
  result[sku] = [...alone.keys()]
    .map((other) => {
      const both = pairs.get(`${sku} ${other}`) ?? 0;
      return { other, both, lift: (both * baskets.length) / (alone.get(sku) * alone.get(other)) };
    })
    .filter((x) => x.both >= MIN_BASKETS && x.lift > 1)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, KEEP)
    .map((x) => x.other);
}
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n");
console.log(`${baskets.length.toLocaleString()} baskets, ${Object.values(result).filter((r) => r.length).length} of ${alone.size} products have a match`);
