// Round 3: the surge detector with day-total vs cleaned weekend factors, on one benchmark world.
// usage: node detector_weekend.js <seed> [weekendSpread] [serverDir]  -> results/v7/detector_<s|v><seed>.json
// Summary metrics at the production rule, weekend/weekday splits, and a sweep of the alert threshold
// and significance cut-off (surge events caught vs false-alarm episodes) for each.
const path = require("path");
const S = path.resolve(process.argv[4] || path.join(__dirname, "../.."));
const { buildWorld } = require(path.join(S, "eval/syntheticWorld"));
const { collectDetectorSamples, summarize } = require(path.join(S, "eval/detectorEval"));
const { classificationMetrics, rocAuc } = require(path.join(S, "eval/metrics"));
const { computeWeekendFactors } = require(path.join(S, "src/engine/velocity"));
const model = require(path.join(S, "src/engine/ml/demandForecastModel"));
const seed = Number(process.argv[2]), spread = Number(process.argv[3] || 0);
const HOUR = 3600e3, DAY = 24 * HOUR;

// The forecaster's cleaned factors, as a training run on that day would store them.
function cleanedFactors(world) {
  const byDay = new Map();
  return (area, ref) => {
    const dayKey = new Date(ref - 1).toDateString();
    if (!byDay.has(dayKey)) {
      const plain = {};
      for (const a of world.areas) {
        const history = world.orders.filter((o) => o.areaId === a._id && o.placedAt >= ref - 15 * DAY && o.placedAt < ref);
        plain[a._id] = computeWeekendFactors(history, { referenceTime: new Date(ref - 1), days: 14 });
      }
      byDay.set(dayKey, model.modelWeekendProfile({ areas: world.areas, orders: world.orders, categories: world.categories,
        festivalsByCity: world.festivalsByCity, now: ref - 1, weekendFactorsByArea: plain }).weekendFactorsByArea);
    }
    return byDay.get(dayKey)[area._id] || {};
  };
}
// The detector's rule replayed at another base threshold / z cut-off (as detectorEval's replayRule).
const replay = (x, thrBase, minZ) => {
  if (x.thresholdUsed === null) return false;
  const thr = (x.thresholdUsed * thrBase) / 50;
  if (!(x.score >= thr)) return false;
  return x.zScore >= minZ || (x.sustainedPct >= thr && x.sustainedZ >= minZ);
};
function eventScore(world, samples, pred) {
  const series = new Map();
  samples.forEach((x, i) => { const k = `${x.areaId}|${x.category}`; (series.get(k) || series.set(k, []).get(k)).push(i); });
  const events = world.events.filter((e) => e.kind === "surge");
  let caught = 0, first = 0, falseEpisodes = 0, tp = 0, fp = 0, fn = 0;
  for (const e of events) {
    const hits = series.get(`${e.areaId}|${e.category}`).filter((i) => samples[i].h >= e.startH && samples[i].h < e.endH && pred[i]).map((i) => samples[i].h);
    if (hits.length) { caught++; if (Math.min(...hits) === e.startH) first++; }
  }
  for (const idxs of series.values()) {
    let inRun = false, truth = false;
    for (const i of idxs) {
      if (pred[i]) { if (!inRun) { inRun = true; truth = false; } if (samples[i].truth) truth = true; }
      else if (inRun) { if (!truth) falseEpisodes++; inRun = false; }
    }
    if (inRun && !truth) falseEpisodes++;
  }
  samples.forEach((x, i) => { if (pred[i] && x.truth) tp++; else if (pred[i]) fp++; else if (x.truth) fn++; });
  return { eventRecall: caught / events.length, firstHour: first / events.length,
    falseAlarmsPerStoreDay: falseEpisodes / (world.areas.length * (world.days - world.warmupDays)), f1: (2 * tp) / (2 * tp + fp + fn), precision: tp / (tp + fp) };
}
(async () => {
  const world = buildWorld({ seed, weekendSpread: spread });
  const out = {};
  for (const mode of ["plain", "cleaned"]) {
    const { samples, insufficient } = await collectDetectorSamples(world, mode === "cleaned" ? { weekendFactorsAt: cleanedFactors(world) } : {});
    const sum = summarize(world, samples, insufficient);
    const isWk = (x) => [0, 6].includes(world.hourStart(x.h).getDay());
    const sweep = [];
    for (const minZ of [2, 2.5, 3]) for (let thr = 20; thr <= 120; thr += 5) sweep.push({ thr, minZ, ...eventScore(world, samples, samples.map((x) => replay(x, thr, minZ))) });
    out[mode] = { overall: sum.overall, auc: rocAuc(samples), events: sum.events, weekend: classificationMetrics(samples.filter(isWk)),
      weekday: classificationMetrics(samples.filter((x) => !isWk(x))), sweep };
  }
  const name = `${spread ? "v" : "s"}${seed}`;
  require("fs").writeFileSync(path.join(__dirname, "results/v7", `detector_${name}.json`), JSON.stringify(out));
  const f = (r) => `F1 ${(r.overall.f1 * 100).toFixed(1)} P ${(r.overall.precision * 100).toFixed(1)} events ${(r.events.eventRecall * 100).toFixed(1)} false alarms/store-day ${r.events.falseAlarmsPerStoreDay.toFixed(2)} AUC ${r.auc.toFixed(3)}`;
  console.log(`${name} day totals: ${f(out.plain)} | cleaned: ${f(out.cleaned)}`);
})();
