// Exports the production feature rows (train/test per rolling origin) to CSV so
// many model families can be benchmarked on exactly the data production sees.
// usage:
//   node export.js <serverDir> <outFile> synth <seed> <worldDays> <originDays,csv> <trainLookbackDays>
//   node export.js <serverDir> <outFile> db
// env (round 3): WEEKEND_MODE=current|pooled|oracle|robust|robust+hier+all|... (weekend_estimators.js),
//   WEEKEND_SPREAD / WEEKEND_CAT_SPREAD = per-store / per-category weekend lift spread of the world
const fs = require("fs");
const path = require("path");
const [SERVER, OUT, MODE, ...rest] = process.argv.slice(2);
const { buildWorld, mulberry32 } = require(path.join(SERVER, "eval/syntheticWorld"));
const model = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { FEATURE_NAMES } = require(path.join(SERVER, "src/engine/ml/features"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));
const { median } = require(path.join(SERVER, "eval/metrics"));
const HOUR = 3600e3;
const I = (n) => FEATURE_NAMES.indexOf(n);

const EXTRA = ["lag2", "lag3", "lag24", "ratio2", "otherCatRatio1"];
const CAND = ["ratio3", "runLen", "maxRatio3", "todayRatio", "lag1share"];
const TRUTH = ["normal", "normalPrev", "normalPrev2", "evNow", "evPrev", "evSame", "evHour", "festM", "scale"];
const HEADER = ["seed", "origin", "split", "area", "category", "t", "hour", "label", ...FEATURE_NAMES, ...EXTRA, "median5d", "isSurge", "trueRate", "oracle", "causalRate", ...CAND, ...TRUTH];

// Adds candidate extra features computed from neighbouring rows of the same store.
function addExtras(rows, unitsAt) {
  const byKey = new Map(rows.map((r) => [`${r.areaId}|${r.category}|${r.windowEnd.getTime()}`, r]));
  const byStoreTime = new Map();
  for (const r of rows) {
    const k = `${r.areaId}|${r.windowEnd.getTime()}`;
    (byStoreTime.get(k) || byStoreTime.set(k, []).get(k)).push(r);
  }
  for (const r of rows) {
    const t = r.windowEnd.getTime();
    const s = t - HOUR; // start of the labelled hour
    r.lag2 = unitsAt(r.areaId, r.category, s - 2 * HOUR);
    r.lag3 = unitsAt(r.areaId, r.category, s - 3 * HOUR);
    r.lag24 = unitsAt(r.areaId, r.category, s - 24 * HOUR);
    const older = byKey.get(`${r.areaId}|${r.category}|${t - 2 * HOUR}`);
    const profile2 = older ? older.features[I("profileDemand")] / older.features[I("festivalMultiplier")] : null;
    r.ratio2 = profile2 === null ? "" : (r.lag2 + 1) / (profile2 + 1);
    const others = (byStoreTime.get(`${r.areaId}|${t}`) || []).filter((o) => o.category !== r.category);
    r.otherCatRatio1 = others.length ? others.reduce((a, o) => a + o.features[I("recentVsProfile")], 0) / others.length : "";
    r.median5d = median([1, 2, 3, 4, 5].map((d) => unitsAt(r.areaId, r.category, s - d * 24 * HOUR)));
    // ratio of the hour k hours before the label hour to its profile (k = 1 is recentVsProfile)
    const ratioK = (k) => {
      const row = byKey.get(`${r.areaId}|${r.category}|${t - (k - 1) * HOUR}`);
      return row ? row.features[I("recentVsProfile")] : null;
    };
    const r3 = ratioK(3);
    r.ratio3 = r3 === null ? "" : r3;
    let run = 0;
    for (let k = 1; k <= 6; k++) { const q = ratioK(k); if (q === null || q < 1.5) break; run++; }
    r.runLen = run;
    r.maxRatio3 = Math.max(...[1, 2, 3].map((k) => ratioK(k) ?? 1));
    // units so far today vs the profile so far today (day-level shift), from hours before the label hour
    const startOfDay = new Date(s); startOfDay.setHours(0, 0, 0, 0);
    let u = 0, p = 0;
    for (let h = startOfDay.getTime(); h < s; h += HOUR) {
      const row = byKey.get(`${r.areaId}|${r.category}|${h + HOUR}`);
      if (!row) continue;
      u += row.label; p += row.features[I("profileDemand")];
    }
    r.todayRatio = (u + 3) / (p + 3);
    // this category's share of the store's units last hour
    const tot = (byStoreTime.get(`${r.areaId}|${t - HOUR}`) || []).reduce((a, o) => a + o.label, 0);
    const own = byKey.get(`${r.areaId}|${r.category}|${t - HOUR}`)?.label ?? 0;
    r.lag1share = (own + 1) / (tot + 3);
  }
}

const lines = [HEADER.join(",")];
const emit = (meta, r, truth = {}) =>
  lines.push([meta.seed, meta.origin, meta.split, r.areaId, r.category, r.windowEnd.getTime(), new Date(r.windowEnd.getTime() - HOUR).getHours(), r.label,
    ...r.features.map((v) => +v.toFixed(5)), ...EXTRA.map((k) => (r[k] === "" ? "" : +(+r[k]).toFixed(5))), r.median5d,
    truth.isSurge ? 1 : 0, truth.rate ?? "", truth.rate === undefined ? "" : Math.round(truth.rate), truth.causal ?? "",
    ...CAND.map((k) => (r[k] === "" || r[k] === undefined ? "" : +(+r[k]).toFixed(5))), ...TRUTH.map((k) => truth[k] ?? "")].join(","));

function factorsAt(areas, orders, cutoffFor) {
  const out = {};
  for (const area of areas) {
    const id = area._id.toString();
    const cutoff = cutoffFor(id);
    if (cutoff === undefined) continue;
    const past = orders.filter((o) => o.areaId.toString() === id && new Date(o.placedAt).getTime() < cutoff);
    out[id] = computeWeekendFactors(past, { referenceTime: new Date(cutoff) });
  }
  return out;
}

async function synth([seedArg, daysArg, originsArg, lookbackArg]) {
  const seed = Number(seedArg), days = Number(daysArg), lookback = Number(lookbackArg);
  const world = buildWorld({ seed, days, weekendSpread: +(process.env.WEEKEND_SPREAD || 0), weekendCategorySpread: +(process.env.WEEKEND_CAT_SPREAD || 0) });
  Math.random = mulberry32(seed + 7);
  const base = { areas: world.areas, orders: world.orders, categories: world.categories, festivalsByCity: world.festivalsByCity };
  const unitsAt = (areaId, category, startMs) => {
    const h = Math.round((startMs - world.start.getTime()) / HOUR);
    return world.units.get(`${areaId}|${category}|${h}`) ?? 0;
  };
  const eventsById = new Map(world.events.map((e) => [e.id, e]));
  for (const day of originsArg.split(",").map(Number)) {
    const cutoff = world.start.getTime() + day * 24 * HOUR;
    let weekendFactorsByArea = factorsAt(world.areas, world.orders, () => cutoff);
    if (process.env.WEEKEND_MODE) {
      const truth = Object.fromEntries(world.areas.map((a) => [a._id, Object.fromEntries(world.categories.map((c) => [c, world.weekendLift.get(`${a._id}|${c}`)]))]));
      weekendFactorsByArea = require("./weekend_estimators")(SERVER).estimate(process.env.WEEKEND_MODE, { ...base, cutoff, truth });
    }
    if (process.env.WEEKEND_ORACLE) weekendFactorsByArea = Object.fromEntries(world.areas.map((a) => [a._id, { beverages: 1.25, snacks: 1.25, essentials: 1.25 }]));
    if (process.env.WEEKEND_POOLED) {
      const cats = {};
      for (const f of Object.values(weekendFactorsByArea)) for (const [c, v] of Object.entries(f)) (cats[c] ||= []).push(v);
      const med = Object.fromEntries(Object.entries(cats).map(([c, v]) => [c, v.sort((x, y) => x - y)[Math.floor(v.length / 2)]]));
      weekendFactorsByArea = Object.fromEntries(world.areas.map((a) => [a._id, med]));
    }
    const hourShares = model.computeHourShares({ ...base, now: cutoff, weekendFactorsByArea });
    const train = await model.buildTrainingRows({ ...base, now: cutoff, lookbackDays: Math.min(lookback, day - 1), weekendFactorsByArea, hourShares });
    const test = await model.buildTrainingRows({ ...base, now: cutoff + 24 * HOUR, lookbackDays: 2, weekendFactorsByArea, hourShares });
    addExtras(train, unitsAt);
    addExtras(test, unitsAt);
    const truthOf = (r) => {
      const h = Math.round((r.windowEnd.getTime() - world.start.getTime()) / HOUR) - 1;
      const t = world.truth.get(`${r.areaId}|${r.category}|${h}`);
      // Best a causal forecaster could know: the normal rate, the festival, an event only
      // once it was already running in the previous hour, and the average weather lift.
      const prev = world.truth.get(`${r.areaId}|${r.category}|${h - 1}`);
      const ev = t?.eventId && prev?.eventId === t.eventId ? eventsById.get(t.eventId).multiplier : 1;
      const area = world.areas.find((a) => a._id === r.areaId);
      const hs = world.hourStart(h);
      const fest = world.festivals.find((f) => f.city === area.city && hs >= f.startDate && hs < f.endDate);
      const festM = fest?.categoryImpacts.find((c) => c.category === r.category)?.multiplier ?? 1;
      const causal = (t?.normal ?? 0) * festM * ev * (r.category === "beverages" ? 1.075 : 1);
      const prev2 = world.truth.get(`${r.areaId}|${r.category}|${h - 2}`);
      const evNow = t?.eventId ? eventsById.get(t.eventId) : null;
      const evPrev = prev?.eventId ? eventsById.get(prev.eventId) : null;
      return { isSurge: t?.isSurge, rate: (t?.normal ?? 0) * (t?.multiplier ?? 1), causal: +causal.toFixed(4),
        normal: +(t?.normal ?? 0).toFixed(4), normalPrev: +(prev?.normal ?? 0).toFixed(4), normalPrev2: +(prev2?.normal ?? 0).toFixed(4),
        evNow: evNow ? evNow.multiplier : 1, evPrev: evPrev ? evPrev.multiplier : 1, evSame: evNow && evPrev === evNow ? 1 : 0,
        evHour: evNow ? h - evNow.startH + 1 : 0, festM, scale: area.scale };
    };
    for (const r of train) emit({ seed, origin: day, split: "train" }, r, truthOf(r));
    for (const r of test) if (r.windowEnd.getTime() > cutoff) emit({ seed, origin: day, split: "test" }, r, truthOf(r));
  }
}

async function db() {
  const dns = require("dns");
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
  require(path.join(SERVER, "node_modules/dotenv")).config({ path: path.join(SERVER, ".env"), quiet: true });
  const mongoose = require(path.join(SERVER, "node_modules/mongoose"));
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const d = mongoose.connection.db; // read-only: find() only
  const [areas, orders, products, festivals] = await Promise.all([
    d.collection("areas").find({}).toArray(),
    d.collection("orders").find({}, { projection: { areaId: 1, items: 1, placedAt: 1, metadata: 1 } }).toArray(),
    d.collection("products").find({}, { projection: { category: 1 } }).toArray(),
    d.collection("festivals").find({}).toArray(),
  ]);
  await mongoose.disconnect();
  for (const o of orders) o.placedAt = new Date(o.placedAt);
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  Math.random = mulberry32(49);

  const now = Date.now();
  const oldest = orders.reduce((m, o) => Math.min(m, o.placedAt.getTime()), now);
  const lookbackDays = Math.ceil((now - oldest) / (24 * HOUR)) + 1;
  const plain = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays });
  const labels = new Map(plain.map((r) => [`${r.areaId}|${r.category}|${r.windowEnd.getTime()}`, r.label]));
  const unitsAt = (a, c, s) => labels.get(`${a}|${c}|${s + HOUR}`) ?? 0;
  const cutoffs = new Map();
  for (const area of areas) {
    const id = area._id.toString();
    const times = plain.filter((r) => r.areaId === id).map((r) => r.windowEnd.getTime());
    if (times.length < 10) continue;
    cutoffs.set(id, Math.min(...times) + 0.7 * (Math.max(...times) - Math.min(...times)));
  }
  const weekendFactorsByArea = factorsAt(areas, orders, (id) => cutoffs.get(id));
  const trainOrders = orders.filter((o) => {
    const c = cutoffs.get(o.areaId.toString());
    return c !== undefined && o.placedAt.getTime() < c;
  });
  const hourShares = model.computeHourShares({ areas, orders: trainOrders, categories, now, days: lookbackDays, weekendFactorsByArea });
  const rows = await model.buildTrainingRows({ areas, orders, categories, festivalsByCity, now, lookbackDays, weekendFactorsByArea, hourShares });
  addExtras(rows, unitsAt);
  for (const r of rows) {
    const c = cutoffs.get(r.areaId);
    if (c === undefined) continue;
    emit({ seed: "db", origin: 0, split: r.windowEnd.getTime() <= c ? "train" : "test" }, r);
  }
}

(MODE === "db" ? db() : synth(rest))
  .then(() => { fs.writeFileSync(OUT, lines.join("\n")); console.error(`${OUT}: ${lines.length - 1} rows`); })
  .catch((e) => { console.error(e); process.exit(1); });
