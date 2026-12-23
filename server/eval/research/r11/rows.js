/**
 * Round 11, step 1: hours with a known answer, for the surge model.
 *
 *   node r11/rows.js <out> generated <seed> [plain]     a made-up network; "plain" = the official benchmark's own world
 *   node r11/rows.js <out> china <r9 folder> <network>  real sales of six stores, surges added
 *   node r11/rows.js <out> us <orders.csv.gz>           real baskets, surges added
 *
 * Writes <out>.f32: truth columns, then SURGE_INPUTS. Added surges scale real
 * hours with units from the same store and hour of other days, so real unevenness is kept.
 */
const fs = require("fs");
const path = require("path");
const SERVER = path.join(__dirname, "../../..");
const { modelWeekendProfile } = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));
const { SURGE_INPUTS, HISTORY_HOURS, normalFor, surgeInputs } = require(path.join(SERVER, "src/engine/ml/surgeInputs"));
const { build, hindsight, HOUR } = require("./world");

const DAY = 24 * HOUR;
const TRUTH = ["store", "category", "hour", "multiplier", "surgeNow", "surgeSoon", "event", "festival", "natural", "rule", "soldSoon", "usualSoon", "rawSoon", "true0", "true1", "true2", "sold12", "sold24", "usual12", "usual24"];
const [OUT, KIND, A, B] = process.argv.slice(2);
const world = build(KIND, A, B);
const { S, C, hours, start, units, mult, event, festival, weather, from } = world;
const hourArr = Array.from({ length: hours + 4 }, (_, h) => new Date(start + h * HOUR + HOUR / 2).getHours());
const weekendArr = Array.from({ length: hours + 4 }, (_, h) => [0, 6].includes(new Date(start + h * HOUR + HOUR / 2).getDay()));
const usual = world.normal ?? hindsight(world.raw ?? units, (h) => weekendArr[h]);
const reversed = units.map((u) => Float32Array.from(u).reverse());
const areas = Array.from({ length: S }, (_, s) => ({ _id: `s${s}`, city: `c${s}`, capacity: {}, config: {} })), categories = Array.from({ length: C }, (_, c) => `k${c}`);
const orders = [];
for (let s = 0; s < S; s++) for (let h = 0; h < hours; h++) { const items = []; for (let c = 0; c < C; c++) if (units[s * C + c][h] > 0) items.push({ category: categories[c], qty: units[s * C + c][h] }); if (items.length) orders.push({ areaId: `s${s}`, placedAt: new Date(start + h * HOUR + HOUR / 2), items }); }

const median5 = (v) => v.sort((a, b) => a - b)[2];
/** Today's rule (ruleBasedDetector.js), on hourly totals. */
function rule(k, h, wf) {
  const u = units[k], w = (j) => (weekendArr[j] ? wf : 1), test = (windows) => {
    let now = 0; const past = [0, 0, 0, 0, 0];
    for (let i = 0; i < windows; i++) { now += u[h - i]; }
    for (let d = 1; d <= 5; d++) { for (let i = 0; i < windows; i++) past[d - 1] += u[h - d * 24 - i] ?? 0; past[d - 1] *= w(h - windows + 1) / w(h - d * 24 - windows + 1); }
    const base = Math.max(2 * windows, median5(past));
    return [((now - base) / base) * 100, (now - base) / Math.sqrt((1 + Math.PI / 10) * Math.max(base, 1))];
  };
  // The app lowers its limit from three days before a festival (festival.repository.js).
  const lift = Math.max(weather[k][h], ...festival[k].subarray(h + 1, h + 74)), limit = 50 / lift;
  const [pct, zed] = test(1); if (pct < limit) return 0; if (zed >= 2.5) return 1;
  const [pct2, zed2] = test(2); return pct2 >= limit && zed2 >= 2.5 ? 1 : 0;
}

const rows = [];
const ahead = (v, h, n) => { let s = 0; for (let i = 1; i <= n; i++) s += v[h + i]; return s; };
const STEP = 7;
for (let day = Math.floor(from / 24); day < hours / 24; day += STEP) {
  const cutoff = start + day * DAY, past = orders.filter((o) => o.placedAt < cutoff && o.placedAt >= cutoff - 22 * DAY);
  const festivalsByCity = Object.fromEntries(areas.map((a) => [a.city, []]));
  const plainFactors = Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(past.filter((o) => o.areaId === a._id), { referenceTime: new Date(cutoff) })]));
  const profile = modelWeekendProfile({ areas, orders: past, categories, festivalsByCity, now: cutoff, weekendFactorsByArea: plainFactors });
  for (let h = day * 24; h < Math.min((day + STEP) * 24, hours - 24); h++) {
    const hourOf = (k) => hourArr[h - k], weekendAt = (k) => weekendArr[h - k];
    const normals = units.map((u, k) => {
      const s = Math.floor(k / C), c = k % C, f = festival[k];
      return normalFor({ units: reversed[k].subarray(hours - 1 - h), known: h + 1, hourOf, weekendAt, festivalAt: (i) => f[h - i] ?? 1, shares: profile.hourShares[categories[c]], weekendFactor: profile.weekendFactorsByArea[`s${s}`]?.[categories[c]] ?? 1 });
    });
    for (let k = 0; k < S * C; k++) {
      const s = Math.floor(k / C), c = k % C, f = festival[k];
      const inputs = surgeInputs({
        normal: normals[k], store: normals.filter((_, i) => i !== k && Math.floor(i / C) === s), network: normals.filter((_, i) => i !== k && i % C === c),
        hourOf, festivalAt: (i) => f[h - i] ?? 1, weather: weather[k][h],
      });
      let sold = 0, usually = 0, rawSold = 0; for (let i = 1; i <= 3; i++) { sold += units[k][h + i]; usually += usual[k][h + i]; rawSold += (world.raw ?? units)[k][h + i]; }
      const jump = (a, n) => a >= 1.5 * n && a - n >= Math.max(3, 2 * Math.sqrt(normals[k].lumpiness * n));
      const own = (world.raw ?? units)[k][h];
      rows.push([s, c, h, mult[k][h], mult[k][h] >= 1.5 ? 1 : 0, jump(sold, usually) ? 1 : 0, event[k][h], f[h] > 1 ? 1 : 0,
        world.raw && jump(own, usual[k][h]) ? 1 : 0, rule(k, h, plainFactors[`s${s}`]?.[categories[c]] ?? 1), sold, usually, jump(rawSold, usually) ? 1 : 0, usual[k][h], usual[k][h - 1], usual[k][h - 2], ahead(units[k], h, 12), ahead(units[k], h, 24), ahead(usual[k], h, 12), ahead(usual[k], h, 24), ...inputs]);
    }
  }
}
fs.writeFileSync(`${OUT}.f32`, Buffer.from(new Float32Array(rows.flat()).buffer));
fs.writeFileSync(path.join(path.dirname(OUT), "columns.json"), JSON.stringify([...TRUTH, ...SURGE_INPUTS]));
console.log(path.basename(OUT), rows.length, "rows, surging now", rows.filter((r) => r[4]).length, "soon", rows.filter((r) => r[5]).length);
