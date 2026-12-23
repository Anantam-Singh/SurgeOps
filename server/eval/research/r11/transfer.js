/**
 * Round 11, step 8: which store should send stock, and when? Methods compete on
 * the same sales, deliveries and expiry dates.
 *
 *   node r11/transfer.js <out.json> <kind> <a> [b]      one network, all methods (or those in $METHODS, split by ;)
 *   node r11/transfer.js table <files...>                adds them up
 *
 * Every store gets a delivery at 6:00, every day or every second day, to a level
 * that is sometimes too low and sometimes too high, as when people order by
 * hand. Two of the categories spoil after 2 to 4 days. A move takes 20 minutes plus the ride at 20 km/h.
 */
const fs = require("fs");
const path = require("path");
const SERVER = path.join(__dirname, "../../..");
const { build, mulberry32, HOUR } = require("./world");
const { modelWeekendProfile } = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));
const { normalFor, surgeInputs, AHEAD } = require(path.join(SERVER, "src/engine/ml/surgeInputs"));
const { readSurge, multiplesAhead } = require(path.join(SERVER, "src/engine/ml/surgeModel"));
const { computeDeficit, computeSurplus, findBestSource } = require(path.join(SERVER, "src/engine/recommender/transferRecommender"));
const outlook = require(path.join(SERVER, "src/engine/recommender/stockOutlook"));
const { planTransfers } = require(path.join(SERVER, "src/engine/recommender/transferPlanner"));
const DAY = 24 * HOUR, WASTE = 0.7, trip = (km) => 3 + 0.3 * km;

/** Everything the app would know at the end of each hour: usual sales ahead, the surge reading, the rule's verdict. */
function foresee(w) {
  const { S, C, hours, start, units, festival, weather, from } = w;
  const hourArr = Array.from({ length: hours + 30 }, (_, h) => new Date(start + h * HOUR + HOUR / 2).getHours()), weekendArr = Array.from({ length: hours + 30 }, (_, h) => [0, 6].includes(new Date(start + h * HOUR + HOUR / 2).getDay()));
  const reversed = units.map((u) => Float32Array.from(u).reverse());
  const areas = Array.from({ length: S }, (_, s) => ({ _id: `s${s}`, city: `c${s}`, capacity: {}, config: {} })), categories = Array.from({ length: C }, (_, c) => `k${c}`), orders = [];
  for (let s = 0; s < S; s++) for (let h = 0; h < hours; h++) { const items = []; for (let c = 0; c < C; c++) if (units[s * C + c][h] > 0) items.push({ category: categories[c], qty: units[s * C + c][h] }); if (items.length) orders.push({ areaId: `s${s}`, placedAt: new Date(start + h * HOUR + HOUR / 2), items }); }
  const out = new Map();
  for (let day = Math.floor(from / 24); day < hours / 24; day += 7) {
    const cutoff = start + day * DAY, past = orders.filter((o) => o.placedAt < cutoff && o.placedAt >= cutoff - 22 * DAY);
    const plain = Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(past.filter((o) => o.areaId === a._id), { referenceTime: new Date(cutoff) })]));
    const p = modelWeekendProfile({ areas, orders: past, categories, festivalsByCity: Object.fromEntries(areas.map((a) => [a.city, []])), now: cutoff, weekendFactorsByArea: plain });
    for (let h = day * 24; h < Math.min((day + 7) * 24, hours); h++) {
      const hourOf = (k) => hourArr[h - k], weekendAt = (k) => weekendArr[h - k];
      const normals = units.map((u, k) => { const s = Math.floor(k / C), c = k % C, f = festival[k]; return normalFor({ units: reversed[k].subarray(hours - 1 - h), known: h + 1, hourOf, weekendAt, festivalAt: (i) => f[h - i] ?? 1, shares: p.hourShares[categories[c]], weekendFactor: p.weekendFactorsByArea[`s${s}`]?.[categories[c]] ?? 1 }); });
      out.set(h, normals.map((n, k) => {
        const s = Math.floor(k / C), c = k % C, f = festival[k];
        const x = surgeInputs({ normal: n, store: normals.filter((_, i) => i !== k && Math.floor(i / C) === s), network: normals.filter((_, i) => i !== k && i % C === c), hourOf, festivalAt: (i) => f[h - i] ?? 1, weather: weather[k][h] });
        return { usual: Array.from({ length: 24 }, (_, i) => n.at(-1 - i)), lumpiness: n.lumpiness, now: n.now[0], sold: units[k][h], multiples: multiplesAhead(x), surge: readSurge(x).surging, rule: rule(w, k, h, plain[`s${s}`]?.[categories[c]] ?? 1, weekendArr) };
      }));
    }
  }
  return { sees: out, hourArr };
}
const median5 = (v) => v.sort((a, b) => a - b)[2];
function rule({ units, festival, weather, hours }, k, h, wf, weekend) {
  const u = units[k], w = (j) => (weekend[j] ? wf : 1), test = (n) => { let now = 0; const past = [0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) now += u[h - i]; for (let d = 1; d <= 5; d++) { for (let i = 0; i < n; i++) past[d - 1] += u[h - d * 24 - i] ?? 0; past[d - 1] *= w(h - n + 1) / w(h - d * 24 - n + 1); } const base = Math.max(2 * n, median5(past)); return [((now - base) / base) * 100, (now - base) / Math.sqrt((1 + Math.PI / 10) * Math.max(base, 1))]; };
  const limit = 50 / Math.max(weather[k][h], ...festival[k].subarray(h + 1, h + 74)), [a, z] = test(1); if (a < limit) return false; if (z >= 2.5) return true; const [b, y] = test(2); return b >= limit && y >= 2.5;
}

function simulate(w, seen, method, seed, log = null) {
  const { S, C, hours, units, from } = w, { sees, hourArr } = seen, rand = mulberry32(seed), uni = (a, b) => a + rand() * (b - a), gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const chance = mulberry32(seed + 1); // apart from `rand`, so every method meets the same stores and mistakes
  const place = Array.from({ length: S }, () => [uni(0, 13), uni(0, 13)]), km = (a, b) => 1.4 * Math.hypot(place[a][0] - place[b][0], place[a][1] - place[b][1]);
  const every = rand() < 0.5 ? 1 : 2, keeps = Array.from({ length: C }, (_, c) => (c < 2 ? Math.round(uni(2, 4)) : null));
  // The fill levels are drawn up front, so every method faces the same mistakes.
  const fills = Array.from({ length: S * C }, () => Array.from({ length: Math.ceil(hours / 24) }, () => Math.min(2.5, Math.max(0.5, 1.2 * Math.exp(0.35 * gauss())))));
  const shelf = Array.from({ length: S * C }, () => []), moving = [], maxUnits = new Float64Array(S * C).fill(1), episode = new Uint8Array(S * C);
  const r = { sold: 0, short: 0, wasted: 0, trips: 0, km: 0, moved: 0, calls: 0, asked: 0, right: 0 };
  const wait = +(method.match(/approved (\d+) h later/)?.[1] ?? 0), asked = new Map();
  const stock = (k) => shelf[k].reduce((a, b) => a + b.units, 0);
  const add = (k, n, until) => { if (n > 0) { shelf[k].push({ units: n, until }); shelf[k].sort((a, b) => a.until - b.until); } };
  const take = (k, n, newest = false) => { const got = []; while (n > 0 && shelf[k].length) { const b = newest ? shelf[k].at(-1) : shelf[k][0], q = Math.min(n, b.units); got.push({ units: q, until: b.until }); b.units -= q; n -= q; if (b.units <= 0) newest ? shelf[k].pop() : shelf[k].shift(); } return got; };
  const coming = (k) => moving.filter((m) => m.k === k).reduce((a, m) => a + m.lots.reduce((x, b) => x + b.units, 0), 0);
  const truly = (k, h, n) => { let s = 0; for (let i = 1; i <= n && h + i < hours; i++) s += units[k][h + i]; return s; };
  const send = (h, a, b, c, n) => { const lots = take(a * C + c, n, false), got = lots.reduce((x, l) => x + l.units, 0); if (!got) return; const d = km(a, b); moving.push({ k: b * C + c, at: h + 1 + Math.round((20 + (d / 20) * 60) / 60), lots }); r.trips++; r.km += d; r.moved += got; };

  for (let h = from; h < hours; h++) {
    for (let k = 0; k < S * C; k++) { while (shelf[k].length && shelf[k][0].until <= h) r.wasted += shelf[k].shift().units; }
    for (let i = moving.length - 1; i >= 0; i--) if (moving[i].at <= h) { for (const l of moving[i].lots) l.until > h ? add(moving[i].k, l.units, l.until) : (r.wasted += l.units); moving.splice(i, 1); }
    const day = Math.floor(h / 24);
    if ((hourArr[h] === 6 && (day - Math.floor(from / 24)) % every === 0) || h === from) for (let k = 0; k < S * C; k++) {
      const usual = (sees.get(h - 1) ?? sees.get(h))[k].usual.reduce((a, b) => a + b, 0) * every, level = Math.ceil(usual * fills[k][day]);
      maxUnits[k] = Math.max(1, usual * 1.5); add(k, level - stock(k) - coming(k), keeps[k % C] ? h + keeps[k % C] * 24 : Infinity);
    }
    for (let k = 0; k < S * C; k++) { const want = units[k][h], got = take(k, want).reduce((a, b) => a + b.units, 0); r.sold += got; r.short += want - got; }
    if (method === "none" || h > hours - 3) continue;

    let left = 1; while (!(hourArr[h + left] === 6 && (Math.floor((h + left) / 24) - Math.floor(from / 24)) % every === 0) && left < 48) left++;
    const now = sees.get(h);
    if (method === "today" || method === "trained alert") {
      const areas = Array.from({ length: S }, (_, s) => ({ _id: `${s}`, geo: { coordinates: [77.5 + place[s][0] / 108, 12.9 + place[s][1] / 111] }, capacity: { reorderBufferPct: 15 }, categoryStock: Object.fromEntries(Array.from({ length: C }, (_, c) => [`k${c}`, { maxUnits: maxUnits[s * C + c], currentUnits: stock(s * C + c) }])) }));
      for (let k = 0; k < S * C; k++) {
        const flag = method === "today" ? now[k].rule : now[k].surge; if (!flag) { episode[k] = 0; continue; } if (episode[k]) continue;
        const s = Math.floor(k / C), c = k % C, need = Math.max(computeDeficit(areas[s], `k${c}`), Math.round(now[k].usual[0] * now[k].multiples[3]));
        if (need < 1) continue;
        const best = findBestSource({ targetArea: areas[s], candidateAreas: areas, category: `k${c}`, deficit: need, perishableRisk: keeps[c] ? "high" : "low" });
        if (best?.transferQty) { episode[k] = 1; send(h, +best.sourceAreaId, s, c, best.transferQty); }
      }
      continue;
    }
    if (method.startsWith("SurgeOps itself")) {
      // The app's own planner: one suggestion per store and category an hour, and the sender keeps its 15% reserve.
      const stores = Array.from({ length: S }, (_, s) => ({ id: s, coordinates: [77.5 + place[s][0] / 108, 12.9 + place[s][1] / 111], shelves: Object.fromEntries(Array.from({ length: C }, (_, c) => [c, { stock: stock(s * C + c), reserve: 0.15 * maxUnits[s * C + c] }])) }));
      const readings = new Map(now.map((e, k) => [`${Math.floor(k / C)}|${k % C}`, e]));
      const plans = planTransfers({ stores, readings, freshShare: (c) => (keeps[c] !== null ? 1 : 0), skip: (t, c) => coming(t * C + +c) > 0 });
      // A person who takes `wait` hours to approve: until then the suggestion stays open and its numbers are kept current.
      const open = new Set(plans.filter((p) => p.best).map((p) => p.key));
      for (const key of asked.keys()) if (!open.has(key)) asked.delete(key);
      for (const p of plans) {
        if (!p.best) continue;
        if (!asked.has(p.key)) asked.set(p.key, h);
        if (h - asked.get(p.key) < wait) continue;
        asked.delete(p.key); send(h, p.best.sourceId, p.targetId, +p.category, p.best.units);
      }
      continue;
    }
    // Methods that look at what each store will sell. "24 h": the delivery time isn't known, so they plan a day ahead.
    const perfect = method === "perfect", plan = method.includes("delivery time") || perfect ? left : 24;
    const view = (k) => { const c = k % C, e = now[k], cover = perfect ? truly(k, h, plan) : outlook.expectedSales(e.usual, e.multiples, plan); return { stock: stock(k) + coming(k), cover, keeps: keeps[c] ? (perfect ? truly(k, h, 48) : outlook.expectedSales(e.usual, e.multiples, 48)) : null, lumpiness: perfect ? 0.05 : e.lumpiness }; };
    for (let k = 0; k < S * C; k++) {
      const s = Math.floor(k / C), c = k % C; let target = view(k); if (target.stock >= target.cover * 2.2) continue;
      const out = outlook.shortage(target.stock, target.cover, target.lumpiness);
      if (out.chance >= 0.5) { r.asked++; if (truly(k, h, plan) > target.stock) r.right++; }
      if (out.units < 2) continue;
      for (let round = 0; round < 2; round++) {
        const options = [];
        for (let o = 0; o < S; o++) { if (o === s) continue; const source = view(o * C + c); source.stock = stock(o * C + c); const v = outlook.transferWorth(source, target, { wasteCost: WASTE, tripCost: trip(km(o, s)) }); if (v.units > 0 && v.worth > 1) options.push({ o, v, km: km(o, s), stock: source.stock }); }
        if (!options.length) break;
        // For the trained chooser: every option, and what it turned out to be worth.
        if (log && options.length > 1) { const id = log.length ? log.at(-1)[0] + 1 : 0; for (const { o, v, km: d, stock: st } of options) {
          const q = o * C + c, src = view(q), n = v.units, over = (x) => Math.max(0, x), dt = truly(k, h, left), ds = truly(q, h, left);
          const saved = Math.min(n, over(dt - target.stock)), lost = over(ds - (st - n)) - over(ds - st);
          const spared = keeps[c] ? (over(st - truly(q, h, 48)) - over(st - n - truly(q, h, 48))) - (over(target.stock + n - truly(k, h, 48)) - over(target.stock - truly(k, h, 48))) : 0;
          log.push([id, saved - lost + WASTE * spared - trip(d), v.worth, v.saved, v.lost, v.wasteAvoided, n, d, st, src.cover, target.stock, target.cover, src.lumpiness, target.lumpiness, now[q].multiples[3], now[q].multiples[24], now[k].multiples[3], now[k].multiples[24], +now[q].surge, +now[k].surge, keeps[c] ? 1 : 0]); } }
        const pick = method.includes("nearest") ? options.reduce((a, b) => (b.km < a.km ? b : a)) : method.includes("fullest") ? options.reduce((a, b) => (b.stock > a.stock ? b : a)) : method.includes("any") ? options[Math.floor(chance() * options.length)] : options.reduce((a, b) => (b.v.worth > a.v.worth ? b : a));
        send(h, pick.o, s, c, pick.v.units); target = { ...target, stock: target.stock + pick.v.units };
        if (outlook.shortage(target.stock, target.cover, target.lumpiness).units < 2) break;
      }
    }
    // Fresh food that a store won't sell in time goes where it will be sold, even if nobody is short yet.
    if (method.includes("rescue")) for (let q = 0; q < S * C; q++) {
      const o = Math.floor(q / C), c = q % C; if (!keeps[c]) continue; const source = view(q); source.stock = stock(q);
      if (source.stock - source.keeps < 4) continue;
      let best = null;
      for (let s = 0; s < S; s++) { if (s === o) continue; const v = outlook.transferWorth(source, view(s * C + c), { wasteCost: WASTE, tripCost: trip(km(o, s)) }); if (v.worth > 2 && (!best || v.worth > best.v.worth)) best = { s, v }; }
      if (best) send(h, o, best.s, c, best.v.units);
    }
  }
  return r;
}

const METHODS = ["none", "today", "trained alert", "outlook, any store that can spare it", "outlook, nearest", "outlook, fullest", "outlook, best worth", "outlook, best worth, delivery time known", "outlook, best worth, rescue", "SurgeOps itself", "SurgeOps itself, approved 1 h later", "SurgeOps itself, approved 3 h later", "SurgeOps itself, approved 6 h later", "perfect"];
module.exports = { foresee, simulate, METHODS, trip, WASTE };

if (require.main === module) {
  const [out, kind, a, b] = process.argv.slice(2);
  if (out === "table") {
    const files = process.argv.slice(3).map((f) => JSON.parse(fs.readFileSync(f))), sum = {};
    for (const f of files) for (const [m, r] of Object.entries(f)) { const t = (sum[m] ??= {}); for (const [k, v] of Object.entries(r)) t[k] = (t[k] ?? 0) + v; }
    const base = sum.none;
    console.log(`${files.length} networks\n${"".padEnd(44)}short   wasted   fewer short  fewer wasted  trips/100 short  km/trip  units/trip`);
    for (const [m, r] of Object.entries(sum)) { const d = r.sold + r.short; console.log(m.padEnd(42), `${((100 * r.short) / d).toFixed(2)}%`.padStart(7), `${((100 * r.wasted) / d).toFixed(2)}%`.padStart(8), `${(100 * (1 - r.short / base.short)).toFixed(0)}%`.padStart(11), `${(100 * (1 - r.wasted / base.wasted)).toFixed(0)}%`.padStart(13), ((100 * r.trips) / base.short).toFixed(1).padStart(13), (r.km / r.trips || 0).toFixed(1).padStart(11), (r.moved / r.trips || 0).toFixed(1).padStart(10), r.asked ? ` running-out calls right ${((100 * r.right) / r.asked).toFixed(0)}%` : ""); }
  } else {
    const w = build(kind, a, b), seen = foresee(w), res = {};
    const seed = 77 + (+b || +a || 0), log = [];
    for (const m of (process.env.METHODS?.split(";") ?? METHODS)) res[m] = simulate(w, seen, m, seed, m === "outlook, best worth" ? log : null);
    fs.writeFileSync(out.replace(/json$/, "f32"), Buffer.from(new Float32Array(log.flat()).buffer));
    fs.writeFileSync(out, JSON.stringify(res));
  }
}
