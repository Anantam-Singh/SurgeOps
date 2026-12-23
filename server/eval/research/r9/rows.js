/**
 * Round 9, step 2: production features for FreshRetailNet's networks.
 *   node r9/rows.js <folder> <part> <parts>
 * Every week from the third, with the profile measured only on earlier days.
 * Writes rows-<part>.f32: network, store, category, hour, label, features.
 */
const fs = require("fs");
const path = require("path");
const SERVER = path.join(__dirname, "../../..");
const model = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
const { computeWeekendFactors } = require(path.join(SERVER, "src/engine/velocity"));

const [DIR, PART, PARTS] = process.argv.slice(2);
const { shape: [networks, stores, cats, days] } = JSON.parse(fs.readFileSync(path.join(DIR, "meta.json")));
const buf = fs.readFileSync(path.join(DIR, "units.f32"));
const units = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const start = new Date(2024, 2, 28).getTime();
const categories = Array.from({ length: cats }, (_, c) => `c${c}`);

(async () => {
  const out = [];
  for (let n = +PART; n < networks; n += +PARTS) {
    const orders = [];
    for (let s = 0; s < stores; s++) for (let h = 0; h < days * 24; h++) {
      const items = [];
      for (let c = 0; c < cats; c++) {
        const qty = units[(((n * stores + s) * cats + c) * days + Math.floor(h / 24)) * 24 + (h % 24)];
        if (qty > 0) items.push({ category: categories[c], qty });
      }
      if (items.length) orders.push({ areaId: String(s), placedAt: new Date(start + h * HOUR + HOUR / 2), items });
    }
    const areas = Array.from({ length: stores }, (_, s) => ({ _id: String(s), city: "x", capacity: { maxUnits: 5000, currentUnits: 4000 }, config: {} }));
    for (let day = 14; day < days; day += 7) {
      const cutoff = start + day * DAY;
      const end = Math.min(cutoff + 7 * DAY, start + days * DAY);
      const near = orders.filter((o) => o.placedAt >= cutoff - 36 * DAY && o.placedAt < end);
      const past = near.filter((o) => o.placedAt < cutoff);
      const base = { areas, categories, festivalsByCity: {} };
      const profile = model.modelWeekendProfile({
        ...base, orders: past, now: cutoff,
        weekendFactorsByArea: Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(past.filter((o) => o.areaId === a._id), { referenceTime: new Date(cutoff) })])),
      });
      const rows = await model.buildTrainingRows({ ...base, orders: near, now: end, lookbackDays: 8, ...profile });
      for (const r of rows) {
        if (r.windowEnd <= cutoff) continue;
        out.push([n, +r.areaId, categories.indexOf(r.category), Math.round((r.windowEnd - start) / HOUR) - 1, r.label, ...r.features.map((v) => (Number.isFinite(v) ? v : 0))]);
      }
    }
  }
  fs.writeFileSync(path.join(DIR, `rows-${PART}.f32`), Buffer.from(new Float32Array(out.flat()).buffer));
  console.log("part", PART, out.length, "rows");
})();
