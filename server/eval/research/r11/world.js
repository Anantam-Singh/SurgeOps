/** Round 11: shops with known surges. See rows.js for the three kinds. */
const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");
const SERVER = path.join(__dirname, "../../..");
const { buildWorld, mulberry32, poisson } = require(path.join(SERVER, "eval/syntheticWorld"));
const HOUR = 3600e3;

const uniform = (r, a, b) => a + r() * (b - a);
const int = (r, a, b) => Math.floor(uniform(r, a, b + 1));

/** Surges to add: sudden or building up, in one category, a whole store, or one category everywhere. */
function plan(rand, S, C, from, hours, perSeries) {
  const mult = Array.from({ length: S * C }, () => new Float32Array(hours).fill(1));
  const event = Array.from({ length: S * C }, () => new Int32Array(hours));
  let id = 0;
  const n = Math.round(((hours - from) / 24) * S * C * perSeries);
  for (let e = 0; e < n; e++) {
    const start = from + int(rand, 0, hours - from - 7);
    if ((start % 24) < 6 && rand() < 0.8) continue;
    const length = int(rand, 1, 6);
    const near = rand() < 0.35;
    const peak = near ? uniform(rand, 1.15, 1.45) : rand() < 0.06 ? uniform(rand, 4, 15) : uniform(rand, 1.5, 4);
    const builds = rand() < 0.4;
    const where = rand();
    const s = int(rand, 0, S - 1), c = int(rand, 0, C - 1);
    const at = where < 0.7 ? [[s, c]] : where < 0.88 ? Array.from({ length: C }, (_, i) => [s, i]) : Array.from({ length: S }, (_, i) => [i, c]);
    id++;
    for (const [si, ci] of at) for (let i = 0; i < length; i++) {
      const k = si * C + ci, m = builds ? 1 + (peak - 1) * Math.min(1, (i + 1) / Math.min(3, length)) : peak;
      if (event[k][start + i]) continue;
      mult[k][start + i] *= m; event[k][start + i] = near ? -id : id;
    }
  }
  return { mult, event };
}

function generated(seed, plain) {
  if (plain) {
    const w = buildWorld({ seed });
    const S = w.areas.length, C = w.categories.length;
    const units = [], mult = [], event = [], festival = [], weather = [];
    const names = new Map(); let sunny = new Set();
    for (const o of w.orders) if (o.metadata.weatherAtOrder) sunny.add(`${o.areaId}|${Math.floor((o.placedAt - w.start) / HOUR)}`);
    for (const a of w.areas) for (const c of w.categories) {
      const u = new Float32Array(w.totalHours), m = new Float32Array(w.totalHours), e = new Int32Array(w.totalHours);
      const f = new Float32Array(w.totalHours).fill(1), sun = new Float32Array(w.totalHours).fill(1);
      for (let h = 0; h < w.totalHours; h++) {
        const t = w.truth.get(`${a._id}|${c}|${h}`); u[h] = w.units.get(`${a._id}|${c}|${h}`); m[h] = t.multiplier;
        if (t.eventId) { if (!names.has(t.eventId)) names.set(t.eventId, names.size + 1); e[h] = names.get(t.eventId); }
        const at = +w.hourStart(h) + HOUR / 2, fest = w.festivals.find((x) => x.city === a.city && at >= x.startDate && at < x.endDate);
        f[h] = fest?.categoryImpacts.find((x) => x.category === c)?.multiplier ?? 1;
        if (c === "beverages" && sunny.has(`${a._id}|${h}`)) sun[h] = 1.3;
      }
      units.push(u); mult.push(m); event.push(e); festival.push(f); weather.push(sun);
    }
    return { S, C, hours: w.totalHours, start: +w.start, units, mult, event, festival, weather, from: w.warmupDays * 24, normal: null };
  }
  // Everything the benchmark's world fixes is drawn at random here, so the model can't learn its habits.
  const rand = mulberry32(seed * 7919), S = int(rand, 4, 9), C = int(rand, 3, 5), days = 24, hours = days * 24;
  const start = new Date(2026, 8, int(rand, 1, 28)).getTime();
  const { mult, event } = plan(rand, S, C, 7 * 24, hours, uniform(rand, 0.15, 0.6));
  const units = [], festival = [], weather = [], normal = [];
  const curves = Array.from({ length: C }, () => { const p1 = uniform(rand, 7, 13), p2 = uniform(rand, 16, 21), a = uniform(rand, .4, 1.2), w1 = uniform(rand, 2, 4), w2 = uniform(rand, 2, 4); return Array.from({ length: 24 }, (_, h) => .12 + a * Math.exp(-((h - p1) ** 2) / (2 * w1 * w1)) + 1.3 * Math.exp(-((h - p2) ** 2) / (2 * w2 * w2))); });
  const fests = Array.from({ length: int(rand, 0, 2) }, () => ({ at: int(rand, 8 * 24, hours - 48), length: int(rand, 12, 60), c: int(rand, 0, C - 1), says: uniform(rand, 1.2, 3), does: uniform(rand, 0, 1.6) }));
  for (let s = 0; s < S; s++) {
    const scale = Math.exp(uniform(rand, Math.log(1), Math.log(40)));
    for (let c = 0; c < C; c++) {
      const base = scale * uniform(rand, .5, 1.5), lump = rand() < .5 ? 0 : uniform(rand, .05, .35), weekend = Math.exp(uniform(rand, -.35, .55)), size = int(rand, 1, 3);
      const own = Array.from({ length: 24 }, () => uniform(rand, .8, 1.2));
      const k = s * C + c, u = new Float32Array(hours), f = new Float32Array(hours).fill(1), sun = new Float32Array(hours).fill(1), nrm = new Float32Array(hours);
      for (let h = 0; h < hours; h++) {
        const d = new Date(start + h * HOUR);
        nrm[h] = base * curves[c][d.getHours()] * own[d.getHours()] * ([0, 6].includes(d.getDay()) ? weekend : 1);
        for (const x of fests) if (x.c === c && h >= x.at && h < x.at + x.length) { f[h] = x.says; mult[k][h] *= 1 + (x.says - 1) * x.does; }
        if (c === 0 && rand() < .25) { sun[h] = 1.3; mult[k][h] *= uniform(rand, 1, 1.4); }
        const noise = lump ? Math.exp(Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()) * lump - lump * lump / 2) : 1;
        const rate = nrm[h] * mult[k][h] * noise; let left = poisson(rand, rate / size); u[h] = 0;
        while (left-- > 0 && size > 1 ? true : left >= 0) u[h] += size > 1 ? int(rand, 1, 2 * size - 1) : 1;
      }
      units.push(u); festival.push(f); weather.push(sun); normal.push(nrm);
    }
  }
  return { S, C, hours, start, units, mult, event, festival, weather, from: 7 * 24, normal };
}

function real(KIND, A, B) {
  let S, C, hours, start, raw;
  if (KIND === "china") {
    const [nets, s, c, days] = JSON.parse(fs.readFileSync(path.join(A, "meta.json"))).shape; [S, C, hours] = [s, c, days * 24];
    const buf = fs.readFileSync(path.join(A, "units.f32")), all = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    start = new Date(2024, 2, 28).getTime();
    raw = Array.from({ length: S * C }, (_, k) => all.slice((+B * S * C + k) * hours, (+B * S * C + k + 1) * hours));
  } else {
    const cat = new Map(require(path.join(SERVER, "data/grocery-history/products.json")).map((p) => [p.sku, p.category])), cats = [...new Set(cat.values())];
    const lines = gunzipSync(fs.readFileSync(A)).toString().trimEnd().split("\n").slice(1).map((l) => l.split(","));
    const stores = [...new Set(lines.map((l) => l[2]))].sort(); [S, C] = [stores.length, cats.length];
    hours = (Math.max(...lines.map((l) => +l[0])) + 1) * 24; start = new Date(2026, 10, 30).getTime();
    raw = Array.from({ length: S * C }, () => new Float32Array(hours));
    for (const [day, minute, store, items] of lines) for (const x of items.split(" ")) { const [sku, q] = x.split(":"); raw[stores.indexOf(store) * C + cats.indexOf(cat.get(sku))][+day * 24 + Math.floor(minute / 60)] += +q; }
  }
  const from = 14 * 24, rand = mulberry32(KIND === "china" ? 5000 + +B : A.length * 31 + fs.statSync(A).size % 9973);
  const { mult, event } = plan(rand, S, C, from, hours, 0.3);
  const units = raw.map((r, k) => r.map((v, h) => {
    let extra = mult[k][h] - 1; if (extra <= 0) return v;
    let sum = v;
    for (; extra > 1e-6; extra -= 1) {
      let d = 0; do d = int(rand, -14, 14); while (d === 0 || h + d * 24 < 0 || h + d * 24 >= hours);
      const other = r[h + d * 24], share = Math.min(1, extra);
      for (let i = 0; i < other; i++) if (rand() < share) sum++;
    }
    return sum;
  }));
  const ones = () => new Float32Array(hours).fill(1);
  return { S, C, hours, start, units, mult, event, festival: raw.map(ones), weather: raw.map(ones), from, normal: null, raw };
}

/** Usual units with hindsight: the same hour on the days around it, without the highest tenth. */
function hindsight(raw, weekendOf) {
  return raw.map((r) => {
    const T = r.length, days = T / 24, byDay = Array.from({ length: days }, (_, d) => { let s = 0; for (let h = 0; h < 24; h++) s += r[d * 24 + h]; return s; });
    const mean = (f) => { const v = byDay.filter((_, d) => weekendOf(d * 24) === f); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    const wf = mean(false) > 0 && mean(true) > 0 ? Math.min(2, Math.max(.5, mean(true) / mean(false))) : 1, w = (h) => (weekendOf(h) ? wf : 1);
    return r.map((_, h) => {
      const v = []; for (let d = -14; d <= 14; d++) { const j = h + d * 24; if (d && j >= 0 && j < T) v.push(r[j] / w(j)); }
      v.sort((a, b) => a - b); const keep = v.slice(0, Math.ceil(v.length * .9)); return (keep.reduce((a, b) => a + b, 0) / keep.length) * w(h) * 1.06;
    });
  });
}

const build = (kind, a, b) => (kind === "generated" ? generated(+a, b === "plain") : real(kind, a, b));

module.exports = { build, hindsight, mulberry32, HOUR };
