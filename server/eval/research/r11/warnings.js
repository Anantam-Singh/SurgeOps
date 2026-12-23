/**
 * Round 11, step 10: "this store will run out before its next delivery". How often
 * is that right, how many are caught, and how many hours ahead?
 *   node r11/warnings.js <out.json> <kind> <a> [b]   |   node r11/warnings.js table <files...>
 * Same deliveries as transfer.js, with no stock moved, so a warning can't undo what it warned of.
 */
const fs = require("fs");
const { build, mulberry32 } = require("./world");
const { foresee } = require("./transfer");
const outlook = require("../../../src/engine/recommender/stockOutlook");
const [out, kind, a, b] = process.argv.slice(2);
const WAYS = { "today's rule": (e) => e.rule, "trained surge alert": (e) => e.surge, "usual sales only": (e, st, left) => outlook.shortage(st, e.usual.slice(0, left).reduce((x, y) => x + y, 0), e.lumpiness).chance >= 0.5 };
for (const c of [0.3, 0.4, 0.5, 0.6]) WAYS[`forecast, chance ${c * 100}%`] = (e, st, left) => outlook.shortage(st, outlook.expectedSales(e.usual, e.multiples, left), e.lumpiness).chance >= c;

if (out === "table") {
  const sum = {}; for (const f of process.argv.slice(3)) for (const [m, r] of Object.entries(JSON.parse(fs.readFileSync(f)))) { const t = (sum[m] ??= {}); for (const [k, v] of Object.entries(r)) t[k] = (t[k] ?? 0) + v; }
  console.log("".padEnd(24), "precision  recall    F1   | days a shelf ran empty: warned  3+ hours ahead  average hours ahead");
  for (const [m, r] of Object.entries(sum)) { const p = r.tp / (r.tp + r.fp), q = r.tp / (r.tp + r.fn), pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7); console.log(m.padEnd(24), pc(p), pc(q), pc((2 * p * q) / (p + q)), "  |", String(r.empty).padStart(8), pc(r.warned / r.empty).padStart(17), pc(r.early / r.empty).padStart(12), (r.lead / r.warned).toFixed(1).padStart(14)); }
} else {
  const w = build(kind, a, b), { S, C, hours, units, from } = w, { sees, hourArr } = foresee(w), rand = mulberry32(991 + (+b || +a || 0));
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()), every = rand() < 0.5 ? 1 : 2;
  const res = Object.fromEntries(Object.keys(WAYS).map((m) => [m, { tp: 0, fp: 0, fn: 0, empty: 0, warned: 0, early: 0, lead: 0 }]));
  const isDelivery = (h) => hourArr[h] === 6 && (Math.floor(h / 24) - Math.floor(from / 24)) % every === 0;
  for (let k = 0; k < S * C; k++) for (let h0 = from; h0 < hours - 48; h0++) {
    if (!isDelivery(h0)) continue;
    let end = h0 + 1; while (!isDelivery(end)) end++;
    const usual = sees.get(h0 - 1) ?? sees.get(h0); let stock = Math.ceil(usual[k].usual.reduce((x, y) => x + y, 0) * every * Math.min(2.5, Math.max(0.5, 1.2 * Math.exp(0.35 * gauss()))));
    let gone = -1, left = stock; for (let h = h0; h < end; h++) { left -= units[k][h]; if (left < 0) { gone = h; break; } }
    const first = {}; let s = stock;
    for (let h = h0; h < end - 1; h++) {
      s -= units[k][h]; if (s <= 0) break; // already empty: nothing left to warn of
      const truth = gone > h, e = sees.get(h)[k];
      for (const [m, f] of Object.entries(WAYS)) { const flag = f(e, s, end - 1 - h); if (flag && first[m] === undefined) first[m] = h; res[m][truth ? (flag ? "tp" : "fn") : flag ? "fp" : "tn"] = (res[m][truth ? (flag ? "tp" : "fn") : flag ? "fp" : "tn"] ?? 0) + 1; }
    }
    if (gone >= 0) for (const m of Object.keys(WAYS)) { const r = res[m]; r.empty++; if (first[m] !== undefined && first[m] < gone) { r.warned++; r.lead += gone - first[m]; if (gone - first[m] >= 3) r.early++; } }
  }
  fs.writeFileSync(out, JSON.stringify(res));
}
