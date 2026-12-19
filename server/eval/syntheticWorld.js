/**
 * syntheticWorld.js
 * Builds a labelled benchmark: N stores x 3 categories x D days of hourly order
 * history, with surge events of KNOWN size injected. Because we know the true
 * demand multiplier for every store/category/hour, every detector verdict and
 * every forecast can be scored against ground truth — which real order data
 * can't give us (nobody labelled which real hours were "surges").
 *
 * What makes it realistic (and harder than scripts/lib/historicalOrders.js):
 *  - Poisson noise on order counts (real count noise), not a gentle ±20% band
 *  - stores of very different volume (0.5x – 8x), so low-volume noise shows up
 *  - diurnal curve + weekend uplift (normal patterns that are NOT surges)
 *  - "near-miss" bumps of +15–45% that SHOULD NOT be called surges
 *  - a multi-day festival and sunny-weather beverage lifts, matching the
 *    model's festival/weather features
 *
 * Ground truth: an hour is a surge when true demand is >= 1.5x the store's
 * normal level for that hour (the project spec's ">50% increase" rule).
 */

const HOUR = 60 * 60 * 1000;

// Same demand shape the seed generator uses, so the benchmark matches the app's assumptions.
const DIURNAL = [
  0.3, 0.2, 0.15, 0.15, 0.2, 0.35, 0.6, 0.9, 1.1, 1.0, 0.9, 0.85,
  0.9, 0.85, 0.8, 0.85, 0.95, 1.2, 1.4, 1.3, 1.1, 0.8, 0.6, 0.4,
];
const CATEGORIES = ["beverages", "snacks", "essentials"];
const BASE_RATE = { beverages: 6, snacks: 5, essentials: 4 }; // units/hour at curve = 1.0
const SKU = { beverages: "BVG-COLA-500", snacks: "SNK-CHIPS-90", essentials: "ESS-MILK-500" };
const STORE_SCALES = [0.5, 1, 1, 2, 2, 4, 4, 8];
const CITIES = ["Bengaluru", "Mumbai"];
const SURGE_RULE = 1.5;

// --- seeded randomness -----------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(rand, lambda) {
  if (lambda <= 0) return 0;
  if (lambda > 30) {
    // Normal approximation for large rates (Box–Muller).
    const z = Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z));
  }
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(); } while (p > L);
  return k - 1;
}

const uniform = (rand, lo, hi) => lo + rand() * (hi - lo);
const randInt = (rand, lo, hi) => Math.floor(uniform(rand, lo, hi + 1));

// --- world -----------------------------------------------------------------

/**
 * @param {object} [opts]
 * @param {number} [opts.seed=42]
 * @param {number} [opts.days=14]
 * @param {number} [opts.warmupDays=5] — first days are baseline history only (no scoring, no events)
 * @param {number} [opts.eventsPerSeries=6] — injected events per store x category
 * @param {number} [opts.weekendSpread=0] — 0: every store sells 1.25x on weekends. Above 0,
 *   each store gets its own weekend lift, 1.25 x e^(spread x a standard normal), as real
 *   stores do (office areas dip on weekends, residential ones rise)
 * @param {number} [opts.weekendCategorySpread=0] — the same, per category within a store
 */
function buildWorld({ seed = 42, days = 14, warmupDays = 5, eventsPerSeries = 6, weekendSpread = 0, weekendCategorySpread = 0 } = {}) {
  const rand = mulberry32(seed);
  // Weekend lifts come from their own random stream, so the default world is unchanged.
  const liftRand = mulberry32(seed + 104729);
  const gauss = () => Math.sqrt(-2 * Math.log(liftRand() || 1e-12)) * Math.cos(2 * Math.PI * liftRand());
  const totalHours = days * 24;

  // Fixed, hour-aligned local end time so runs are reproducible on any machine.
  const end = new Date(2026, 10, 30, 0, 0, 0, 0); // 30 Nov 2026 00:00 local
  const start = new Date(end.getTime() - totalHours * HOUR);
  const hourStart = (h) => new Date(start.getTime() + h * HOUR);

  const areas = STORE_SCALES.map((scale, i) => ({
    _id: `store-${i + 1}`,
    name: `Store ${i + 1} (${scale}x volume)`,
    city: CITIES[i % CITIES.length],
    scale,
    capacity: { maxUnits: 15000, currentUnits: Math.round(15000 * uniform(rand, 0.4, 0.85)) },
    config: { surgeSensitivity: "medium" },
  }));
  const weekendLift = new Map(); // `${areaId}|${category}` -> weekend ÷ weekday demand
  for (const area of areas) {
    const storeLift = 1.25 * Math.exp(weekendSpread * gauss());
    for (const category of CATEGORIES) {
      weekendLift.set(`${area._id}|${category}`, Math.round(storeLift * Math.exp(weekendCategorySpread * gauss()) * 1000) / 1000);
    }
  }

  // One 36-hour festival per city inside the scored period: snacks x2.5, beverages x1.5
  // (same impacts scripts/seed.js uses).
  const festivalStartH = (warmupDays + 3) * 24 + 18;
  const festivals = CITIES.map((city, i) => ({
    city,
    name: `Festival (${city})`,
    startDate: hourStart(festivalStartH + i * 24),
    endDate: hourStart(festivalStartH + i * 24 + 36),
    categoryImpacts: [
      { category: "snacks", multiplier: 2.5 },
      { category: "beverages", multiplier: 1.5 },
    ],
  }));
  const festivalsByCity = Object.fromEntries(CITIES.map((c) => [c, festivals.filter((f) => f.city === c)]));

  // Injected events per store x category, inside the scored period, non-overlapping.
  // ~35% are near-miss bumps (+15–45%) that must NOT be flagged; the rest are
  // real surges of +50% to +300%.
  const events = [];
  for (const area of areas) {
    for (const category of CATEGORIES) {
      const taken = new Set();
      let placed = 0, attempts = 0;
      while (placed < eventsPerSeries && attempts++ < 500) {
        const day = randInt(rand, warmupDays, days - 1);
        const hourOfDay = randInt(rand, 7, 21); // surges happen in trading hours
        const startH = day * 24 + hourOfDay;
        const duration = randInt(rand, 1, 4);
        if (startH + duration > totalHours) continue;
        let clash = false;
        for (let h = startH - 2; h < startH + duration + 2; h++) if (taken.has(h)) clash = true;
        if (clash) continue;
        for (let h = startH; h < startH + duration; h++) taken.add(h);
        const nearMiss = rand() < 0.35;
        const multiplier = nearMiss ? uniform(rand, 1.15, 1.45) : uniform(rand, SURGE_RULE, 4.0);
        events.push({
          id: `${area._id}/${category}/${placed}`,
          areaId: area._id,
          category,
          startH,
          endH: startH + duration, // exclusive
          multiplier: Math.round(multiplier * 100) / 100,
          kind: nearMiss ? "near-miss" : "surge",
        });
        placed++;
      }
    }
  }

  // Generate orders + per-hour ground truth.
  const orders = [];
  const truth = new Map(); // `${areaId}|${category}|${h}` -> {...}
  const units = new Map(); // same key -> units actually sold that hour

  for (const area of areas) {
    const areaEvents = events.filter((e) => e.areaId === area._id);
    for (let h = 0; h < totalHours; h++) {
      const hs = hourStart(h);
      const hod = hs.getHours();
      const dow = hs.getDay();
      const isWeekendHour = dow === 0 || dow === 6;
      const sunny = rand() < 0.25; // store-hour weather: sunny lifts beverages 1.3x
      const fest = festivals.find((f) => f.city === area.city && hs >= f.startDate && hs < f.endDate);

      for (const category of CATEGORIES) {
        const weekend = isWeekendHour ? weekendLift.get(`${area._id}|${category}`) : 1.0;
        const normal = BASE_RATE[category] * area.scale * DIURNAL[hod] * weekend;
        let mult = 1;
        let eventId = null;
        const ev = areaEvents.find((e) => e.category === category && h >= e.startH && h < e.endH);
        if (ev) { mult *= ev.multiplier; eventId = ev.id; }
        const festImpact = fest?.categoryImpacts.find((c) => c.category === category)?.multiplier;
        if (festImpact) mult *= festImpact;
        if (sunny && category === "beverages") mult *= 1.3;

        const qty = poisson(rand, normal * mult);
        const key = `${area._id}|${category}|${h}`;
        truth.set(key, {
          normal,
          multiplier: mult,
          isSurge: mult >= SURGE_RULE,
          eventId,
          festival: Boolean(festImpact),
          scored: h >= warmupDays * 24,
        });
        units.set(key, qty);

        // Split the hour's units into 1-3 unit orders at random minutes. Offsets
        // avoid the exact hour boundary so bucket attribution is unambiguous.
        let remaining = qty;
        while (remaining > 0) {
          const q = Math.min(remaining, randInt(rand, 1, 3));
          remaining -= q;
          orders.push({
            areaId: area._id,
            items: [{ sku: SKU[category], qty: q, category }],
            eventTags: fest ? ["festival"] : ["routine"],
            placedAt: new Date(hs.getTime() + randInt(rand, 1, 3599) * 1000),
            metadata: sunny ? { weatherAtOrder: { condition: "Clear", tempC: 31 } } : {},
          });
        }
      }
    }
  }

  orders.sort((a, b) => a.placedAt - b.placedAt);

  return {
    seed,
    days,
    warmupDays,
    start,
    end,
    hourStart,
    totalHours,
    areas,
    categories: CATEGORIES,
    festivals,
    festivalsByCity,
    events,
    weekendLift,
    orders,
    truth,
    units,
    surgeRule: SURGE_RULE,
  };
}

module.exports = { buildWorld, mulberry32, poisson, HOUR, CATEGORIES };
