// usage: node detector_weekend_db.js [serverDir] (after dbsnap.js). Detector verdicts on the DB snapshot with day-total vs cleaned weekend factors (read-only, offline).
const path = require("path");
const S = path.resolve(process.argv[2] || path.join(__dirname, "../.."));
require(S + "/eval/detectorEval"); // points the detector at the default thresholds, offline
const { detectSurge } = require(S + "/src/engine/detectors/ruleBasedDetector");
const { computeWeekendFactors } = require(S + "/src/engine/velocity");
const model = require(S + "/src/engine/ml/demandForecastModel");
const snap = require("./dbsnap.json");
const HOUR = 3600e3, DAY = 24 * HOUR;
const cats = ["beverages", "snacks", "essentials"];
const fbc = {}; for (const f of snap.festivals) (fbc[f.city] ||= []).push({ ...f, startDate: new Date(f.startDate), endDate: new Date(f.endDate) });
const areas = snap.areas.map((a) => ({ ...a, _id: String(a._id) }));
const orders = snap.orders.map((o) => ({ ...o, areaId: String(o.areaId), placedAt: new Date(o.placedAt) })).sort((a, b) => a.placedAt - b.placedAt);
const active = areas.filter((a) => orders.filter((o) => o.areaId === a._id).length > 1000);
const last = Math.max(...orders.map((o) => +o.placedAt));
const end = new Date(last); end.setMinutes(0, 0, 0);
(async () => {
  const counts = { hours: 0, plainAlerts: 0, cleanedAlerts: 0, differ: 0, onlyPlain: 0, onlyCleaned: 0, weekendHours: 0, weekendDiffer: 0 };
  const cache = new Map();
  for (let ref = end.getTime() - 8 * DAY; ref <= end.getTime(); ref += HOUR) {
    const dayKey = new Date(ref - 1).toDateString();
    if (!cache.has(dayKey)) {
      const plain = {};
      for (const a of active) plain[a._id] = computeWeekendFactors(orders.filter((o) => o.areaId === a._id && o.placedAt >= ref - 15 * DAY && o.placedAt < ref), { referenceTime: new Date(ref - 1), days: 14 });
      const { weekendFactorsByArea } = model.modelWeekendProfile({ areas: active, orders: orders.filter((o) => o.placedAt < ref), categories: cats, festivalsByCity: fbc, now: ref - 1, weekendFactorsByArea: plain });
      cache.set(dayKey, { plain, cleaned: weekendFactorsByArea });
    }
    const f = cache.get(dayKey);
    for (const a of active) {
      const recent = orders.filter((o) => o.areaId === a._id && o.placedAt >= ref - 5 * DAY - 2 * HOUR && o.placedAt < ref);
      for (const c of cats) {
        const run = async (wf) => { try { return (await detectSurge({ orders: recent, area: a, category: c, windowMinutes: 60, referenceTime: new Date(ref), weekendFactor: wf })).surgeDetected; } catch { return null; } };
        const p = await run(f.plain[a._id][c] ?? 1), q = await run(f.cleaned[a._id][c] ?? 1);
        if (p === null || q === null) continue;
        const wk = [0, 6].includes(new Date(ref - 1).getDay());
        counts.hours++; if (wk) counts.weekendHours++;
        if (p) counts.plainAlerts++; if (q) counts.cleanedAlerts++;
        if (p !== q) { counts.differ++; if (wk) counts.weekendDiffer++; if (p) counts.onlyPlain++; else counts.onlyCleaned++; }
      }
    }
  }
  console.log(JSON.stringify(counts));
  require("fs").writeFileSync(path.join(__dirname, "results/v7/detector_db.json"), JSON.stringify(counts));
})();
