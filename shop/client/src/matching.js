/**
 * Product search: closest matches first, then related items. Forgives typos and
 * understands other names, including common Hindi ones, so "doodh", "yogurt"
 * and "biscits" all find something.
 */

const STOP_WORDS = new Set("a an and the of for with to in some i me my we want need get buy find search show please add ka ki ke chahiye do".split(" "));

// What people call things -> the words our products use.
const MEANS = {
  doodh: "milk", dahi: "curd", yogurt: "curd", yoghurt: "curd", makhan: "butter", anda: "eggs", ande: "eggs", paneer: "cheese", cheese: "slice",
  chawal: "rice", aata: "atta", flour: "atta", maida: "atta", roti: "atta", daal: "dal", lentil: "dal", pulse: "dal", chini: "sugar", cheeni: "sugar", shakkar: "sugar", tel: "oil",
  toast: "bread", sandwich: "bread cheese", bun: "pav", vada: "pav", pyaz: "onion", pyaaz: "onion", kanda: "onion", aloo: "potato bhujia", alu: "potato", batata: "potato",
  tamatar: "tomato", gajar: "carrot", kheera: "cucumber", kakdi: "cucumber", kela: "banana", seb: "apple", nimbu: "lemon", nariyal: "coconut", aam: "mango",
  sabzi: "vegetable", sabji: "vegetable", veg: "vegetable", veggie: "vegetable", phal: "fruit", pani: "water", paani: "water", nimbupani: "lime",
  coke: "cola", pepsi: "cola", soda: "lime cola fizz", soft: "cold", thanda: "cold", drink: "drink juice cold water", fanta: "orange fizz", sprite: "lime",
  crisp: "chip", wafer: "chip", lay: "chip", doritos: "nacho", maggi: "noodle", ramen: "noodle", pasta: "noodle", biscuit: "cookie biscuit", mungfali: "peanut", moongfali: "peanut", nut: "peanut", mixture: "namkeen", sev: "bhujia", candy: "chocolate", sweet: "chocolate cookie sugar",
  sabun: "soap", handwash: "soap", toothbrush: "toothpaste", brush: "toothpaste", colgate: "toothpaste", dental: "toothpaste", hair: "shampoo", surf: "detergent", washing: "detergent dishwash", bartan: "dishwash", vim: "dishwash", utensil: "dishwash",
  trash: "garbage", dustbin: "garbage", bin: "garbage", tissue: "toilet towel paper", napkin: "towel", grocery: "staple",
};
// Occasions: loose groups, named by the last word of the product.
const OCCASIONS = {
  breakfast: "loaf bun butter egg milk banana juice", party: "cola chip nacho juice fizz soda", chai: "milk sugar cookie", tea: "milk sugar cookie", salad: "cucumber tomato onion carrot lemon",
  baking: "atta sugar butter egg", clean: "detergent liquid bag towel", bath: "soap shampoo", healthy: "apple banana curd carrot cucumber", curry: "onion tomato dal oil",
};
// Things we don't sell -> what goes into them or comes closest, by the last word
// of the product. Shown as related items, never as matches.
const INSTEAD = {
  pizza: "bun slice tomato onion", burger: "bun slice tomato onion chip", omelette: "egg onion tomato butter", biryani: "rice onion curd oil", pulao: "rice onion carrot", khichdi: "rice dal",
  dosa: "rice dal oil potato", idli: "rice dal", poha: "onion potato peanut lemon", upma: "onion carrot lemon", paratha: "atta potato butter curd", chapati: "atta oil", naan: "atta curd butter", samosa: "potato atta oil", pakora: "onion potato oil", bhaji: "bun potato tomato butter",
  sambar: "dal onion tomato", rajma: "dal rice onion tomato", chole: "dal onion tomato bun", raita: "curd cucumber onion", lassi: "curd sugar", milkshake: "milk banana sugar", smoothie: "banana milk apple curd", kheer: "milk rice sugar", halwa: "carrot milk sugar butter", cake: "atta egg sugar butter", dessert: "chocolate cookie", icecream: "chocolate milk", ghee: "butter", cream: "milk curd butter", jam: "butter loaf", cereal: "milk banana", oat: "milk banana", cornflake: "milk banana",
  meat: "egg dal", chicken: "egg onion tomato curd", fish: "egg lemon", soup: "tomato carrot onion", ketchup: "tomato", sauce: "tomato", popcorn: "chip nacho", beer: "cola soda chip peanut", energy: "drink cola coffee", mop: "liquid towel", facewash: "soap", deodorant: "soap", conditioner: "shampoo",
};

const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ");
const singular = (w) => (w.length > 4 && w.endsWith("oes") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const wordsOf = (text) => plain(text).split(/\s+/).filter(Boolean).map(singular);

/** Edits between two words, counting a swap of neighbours as one. */
export function distance(a, b) {
  let [before, last] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return last[b.length];
}
const typosAllowed = (word) => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/** 0 to 1: how well one typed word fits one of ours. */
function closeness(typed, word) {
  if (typed === word) return 1;
  if (word.startsWith(typed)) return typed.length > 1 ? 0.8 : 0.5;
  if (typed.length > 2 && word.includes(typed)) return 0.6;
  const allowed = typosAllowed(typed);
  if (!allowed || typed[0] !== word[0]) return 0;
  // Compared with the word's start as well, for typos in half-typed words.
  const off = Math.min(distance(typed, word), word.length > typed.length + 1 ? distance(typed, word.slice(0, typed.length)) + 0.5 : Infinity);
  return off <= allowed ? 0.65 - 0.15 * off : 0;
}

const best = (typed, words) => words.reduce((most, w) => Math.max(most, closeness(typed, w)), 0);

function indexOf(p) {
  return { name: wordsOf(p.name), aisle: wordsOf(p.subCategory ?? ""), category: wordsOf(p.category ?? "") };
}

const lookup = (table, typed) => {
  if (Object.hasOwn(table, typed)) return table[typed].split(" ").map(singular);
  if (typed.length < 5) return null;
  const near = Object.keys(table).find((k) => k[0] === typed[0] && Math.abs(k.length - typed.length) < 2 && k.length > 4 && distance(k, typed) === 1);
  return near ? table[near].split(" ").map(singular) : null;
};

/** How well a product fits one typed word. */
function fit(typed, index) {
  const direct = Math.max(best(typed, index.name) * 10, best(typed, index.aisle) * 8, best(typed, index.category) * 4);
  const means = lookup(MEANS, typed);
  const alias = means ? means.reduce((most, w, i) => {
    const weight = i === 0 ? 1 : 0.85;
    return Math.max(most, (index.name.includes(w) ? 9.5 : index.aisle.includes(w) ? 6 : 0) * weight);
  }, 0) : 0;
  const occasion = lookup(OCCASIONS, typed)?.includes(index.name.at(-1)) ? 5 : 0;
  // An exact other name beats a typo of something unrelated.
  return Math.max(alias && direct < 6 ? 0 : direct, alias, occasion);
}

const typedWords = (query) => {
  const all = wordsOf(query);
  const useful = all.filter((w) => !STOP_WORDS.has(w));
  return useful.length ? useful : all;
};

/**
 * @returns {{ matches: object[], related: object[] }} matches fit every word;
 * related fit some of them, or belong with the best matches.
 */
export function searchProducts(products, query, { limit = 12 } = {}) {
  const typed = typedWords(query);
  if (typed.length === 0) return { matches: [], related: [] };

  const scored = products.map((p) => {
    const index = indexOf(p);
    const fits = typed.map((w) => fit(w, index));
    const hits = fits.filter((f) => f > 0).length;
    // Shorter names win a tie: "Milk" means milk before milk chocolate.
    const extraWords = Math.max(0, index.name.length - typed.length);
    // The last word of a name is usually the thing itself, whatever people call it.
    const thing = [typed.at(-1), ...(lookup(MEANS, typed.at(-1)) ?? []).slice(0, 1)];
    const lead = Math.max(...thing.map((w) => closeness(w, index.name.at(-1) ?? ""))) * 1.5;
    return { p, hits, score: fits.reduce((a, b) => a + b, 0) + (hits ? lead - extraWords * 0.3 : 0) };
  });
  const order = (a, b) => (b.p.available > 0) - (a.p.available > 0) || b.hits - a.hits || b.score - a.score;

  const full = scored.filter((s) => s.hits === typed.length);
  const top = Math.max(0, ...full.map((s) => s.score));
  // A weak echo of a strong match is related, not a match.
  const matches = full.filter((s) => s.score >= top * 0.55).sort(order);
  const taken = new Set(matches.map((s) => s.p));
  const instead = matches.length ? [] : typed.flatMap((w) => lookup(INSTEAD, w) ?? []);
  const partial = [
    ...instead.flatMap((w) => scored.filter((s) => wordsOf(s.p.name).at(-1) === w && s.p.available > 0)),
    ...scored.filter((s) => s.hits > 0 && !taken.has(s.p)).sort(order),
  ].map((s) => s.p);

  const seeds = (matches.length ? matches.map((s) => s.p) : partial).slice(0, 3);
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const neighbours = [
    ...products.filter((p) => seeds.some((s) => s.subCategory === p.subCategory)),
    ...seeds.flatMap((s) => (s.goesWith ?? []).slice(0, 4).map((sku) => bySku.get(sku)).filter(Boolean)),
  ].filter((p) => p.available > 0);
  const related = [...new Set([...partial, ...neighbours])].filter((p) => !taken.has(p)).slice(0, limit);
  return { matches: matches.map((s) => s.p), related };
}
