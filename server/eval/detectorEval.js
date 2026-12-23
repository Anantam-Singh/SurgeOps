/**
 * detectorEval.js
 * Scores the surge alerts against the synthetic world's ground truth: the
 * trained detector that production uses (evaluateDetector), and the rule it
 * replaced, which still covers stores with under five days of sales (evaluateRule).
 *
 * The trained detector gets what network.service.js gives it: hourly units of
 * every store, the daily pattern and weekend factors of the last training run
 * (redone every midnight here, every 30 minutes in production), the festival
 * calendar and the weather.
 *
 * The rule: for every store x category x hour in the scored period we call the real
 * detectSurge() exactly as surge.service does (60-min window, 5-day same-hour
 * median baseline, configured threshold) and compare its verdict to the truth.
 * It is given what production gives it: the orders surge.service fetches, the
 * store's weekend factors (computeWeekendFactors over 14 days), and the
 * festival/weather multipliers the 30-minute recalibration job attaches to
 * each store (recalibrate.js), built with the same production functions.
 */

const { classificationMetrics, rocAuc, averagePrecision } = require("./metrics");
const { HOUR } = require("./syntheticWorld");

// The detector reads its threshold config from MongoDB. Point it at the
// production defaults instead (same values getActiveConfig() falls back to) so
// the evaluation runs offline. Must happen before the detector is required.
const DEFAULT_CONFIG = {
  defaults: { surgePctThreshold: 50, windowMinutes: 60, minZScore: 2.5 },
  byCategory: {},
  sensitivityMultipliers: { low: 1.2, medium: 1.0, high: 0.8 },
};
const thresholds = require("../src/config/thresholds");
thresholds.getActiveConfig = async () => DEFAULT_CONFIG;
const { detectSurge, normalLevel, SUSTAINED_WINDOWS } = require("../src/engine/detectors/ruleBasedDetector");
const {
  computeWeekendFactors,
  calculateBaselineDemand,
  calculateCurrentDemand,
  calculateSurgePercentage,
  calculateSurgeZScore,
} = require("../src/engine/velocity");
const { detectWithModel } = require("../src/engine/detectors/trainedDetector");
const { readNetwork, keyOf } = require("../src/engine/ml/networkReader");
const { SURGE_MODEL_VERSION } = require("../src/engine/ml/surgeModel");
const { modelWeekendProfile, festivalMultiplierAt } = require("../src/engine/ml/demandForecastModel");
const { mergeImpacts } = require("../src/engine/enrichers/recalibrate");
const { deriveWeatherImpact } = require("../src/engine/enrichers/weatherEnricher");
const { impactsFromFestivals } = require("../src/engine/enrichers/festivalEnricher");
const { FESTIVAL_LOOKAHEAD_DAYS } = require("../src/modules/events/festival.repository");

const DAY = 24 * HOUR;
const LOOKBACK_MS = 5 * DAY + SUSTAINED_WINDOWS * HOUR; // = surge.service fetchRelevantOrders
const PROFILE_DAYS = 14; // = surge.service WEEKEND_PROFILE_DAYS

// What recalibrateArea() would have stored on the store at time `ref`.
function enrichmentAt(world, area, ref, sunnyHours) {
  const festivals = world.festivals.filter(
    (f) => f.city === area.city && f.startDate.getTime() <= ref + FESTIVAL_LOOKAHEAD_DAYS * DAY && f.endDate.getTime() >= ref
  );
  const weather = sunnyHours.has(Math.floor((ref - 1 - world.start.getTime()) / HOUR)) ? { condition: "Clear" } : null;
  return { categoryMultipliers: mergeImpacts(deriveWeatherImpact(weather), impactsFromFestivals(festivals)) };
}

/** The rule's two-window figures. */
function sustainedStats(orders, category, referenceTime, weekendFactor) {
  const windowMinutes = 60 * SUSTAINED_WINDOWS;
  const { baseline: usual, sampleSize } = calculateBaselineDemand({ orders, category, windowMinutes, referenceTime, weekendFactor });
  const baseline = normalLevel(usual, { orders, category, referenceTime }, SUSTAINED_WINDOWS);
  if (!(baseline > 0)) return { sustainedPct: -Infinity, sustainedZ: -Infinity };
  const current = calculateCurrentDemand({ orders, category, windowMinutes, referenceTime });
  return {
    sustainedPct: calculateSurgePercentage(current, baseline),
    sustainedZ: calculateSurgeZScore(current, baseline, sampleSize),
  };
}

/**
 * The detector's rule at another base threshold / z cut-off, replayed from a
 * sample's recorded figures. thresholdUsed already includes the store's
 * festival/weather adjustment, which scales with the base threshold.
 */
function replayRule(x, baseThreshold, minZ) {
  if (x.thresholdUsed === null) return false;
  const thr = (x.thresholdUsed * baseThreshold) / DEFAULT_CONFIG.defaults.surgePctThreshold;
  if (!(x.score >= thr)) return false;
  return x.zScore >= minZ || (x.sustainedPct >= thr && x.sustainedZ >= minZ);
}

/**
 * Runs the rule over every scored window and returns the raw verdicts.
 * `weekendFactorsAt(area, ref)` replaces the store's weekend factors for the
 * day of `ref` (default: computeWeekendFactors, as surge.service does); the
 * research scripts use it to try other estimators.
 */
async function collectDetectorSamples(world, { weekendFactorsAt } = {}) {
  const samples = [];
  let insufficient = 0;

  for (const area of world.areas) {
    const areaOrders = world.orders.filter((o) => o.areaId === area._id);
    const sunnyHours = new Set(
      areaOrders
        .filter((o) => o.metadata?.weatherAtOrder?.condition === "Clear")
        .map((o) => Math.floor((o.placedAt - world.start.getTime()) / HOUR))
    );
    let lo = 0;
    const weekendFactorsByDay = new Map(); // factors only change at midnight

    for (let h = world.warmupDays * 24; h < world.totalHours; h++) {
      const ref = world.hourStart(h + 1); // detection runs at the end of hour h
      // Slide a window over the (time-sorted) orders: only what the service would fetch.
      while (lo < areaOrders.length && areaOrders[lo].placedAt < ref - LOOKBACK_MS) lo++;
      let hi = lo;
      while (hi < areaOrders.length && areaOrders[hi].placedAt < ref) hi++;
      const recent = areaOrders.slice(lo, hi);

      const dayKey = new Date(ref - 1).toDateString();
      if (!weekendFactorsByDay.has(dayKey) && weekendFactorsAt) weekendFactorsByDay.set(dayKey, weekendFactorsAt(area, ref.getTime()));
      if (!weekendFactorsByDay.has(dayKey)) {
        const history = areaOrders.filter((o) => o.placedAt >= ref - (PROFILE_DAYS + 1) * DAY && o.placedAt < ref);
        weekendFactorsByDay.set(dayKey, computeWeekendFactors(history, { referenceTime: new Date(ref - 1), days: PROFILE_DAYS }));
      }
      const weekendFactors = weekendFactorsByDay.get(dayKey);
      const enrichedArea = { ...area, metadata: { enrichment: enrichmentAt(world, area, ref.getTime(), sunnyHours) } };

      for (const category of world.categories) {
        const t = world.truth.get(`${area._id}|${category}|${h}`);
        let result = null;
        try {
          result = await detectSurge({
            orders: recent,
            area: enrichedArea,
            category,
            windowMinutes: 60,
            referenceTime: ref,
            weekendFactor: weekendFactors[category] ?? 1,
          });
        } catch (err) {
          if (err.code !== "INSUFFICIENT_BASELINE") throw err;
          insufficient++;
        }
        samples.push({
          areaId: area._id,
          scale: area.scale,
          category,
          h,
          truth: t.isSurge,
          multiplier: t.multiplier,
          eventId: t.eventId,
          festival: t.festival,
          normal: t.normal,
          predicted: Boolean(result?.surgeDetected),
          // No verdict (no baseline) ranks below every real score.
          score: result?.surgePercentage ?? -Infinity,
          baseline: result?.baselineDemand ?? 0,
          current: result?.currentDemand ?? null,
          zScore: result?.zScore ?? null,
          thresholdUsed: result?.thresholdUsed ?? null,
          // Two-window figures for every window (the detector only computes
          // them when it needs to), so the what-if tables can replay the rule.
          ...(result ? sustainedStats(recent, category, ref, weekendFactors[category] ?? 1) : {}),
          severity: result?.severity ?? null,
        });
      }
    }
  }

  return { samples, insufficient };
}

/** Runs the trained detector over every scored window. `score` is the chance of a surge. */
function collectTrainedSamples(world) {
  const { areas, categories, warmupDays, totalHours } = world;
  const stores = areas.map((a) => ({ id: a._id, city: a.city, area: a }));
  const festivalsByCity = Object.fromEntries(areas.map((a) => [a.city, world.festivals.filter((f) => f.city === a.city)]));
  const sunny = new Set();
  for (const o of world.orders) {
    if (o.metadata?.weatherAtOrder?.condition === "Clear") sunny.add(`${o.areaId}|${Math.floor((o.placedAt - world.start.getTime()) / HOUR)}`);
  }
  // Newest hour first, as the reader wants it: hour h is at index totalHours - 1 - h.
  const backwards = new Map();
  for (const a of areas) for (const c of categories) {
    backwards.set(keyOf(a._id, c), Float64Array.from({ length: totalHours }, (_, i) => world.units.get(`${a._id}|${c}|${totalHours - 1 - i}`) ?? 0));
  }

  const samples = [];
  let profile = null;
  for (let h = warmupDays * 24; h < totalHours; h++) {
    const now = world.hourStart(h + 1);
    if (!profile || now.getHours() === 0) {
      const orders = world.orders.filter((o) => o.placedAt < now && o.placedAt >= now - (PROFILE_DAYS + 8) * DAY);
      const plain = Object.fromEntries(areas.map((a) => [a._id, computeWeekendFactors(orders.filter((o) => o.areaId === a._id), { referenceTime: now })]));
      profile = modelWeekendProfile({ areas, orders, categories, festivalsByCity, now: now.getTime(), weekendFactorsByArea: plain });
    }
    const readings = readNetwork({
      stores,
      units: new Map([...backwards].map(([key, u]) => [key, u.subarray(totalHours - 1 - h)])),
      known: new Map(areas.map((a) => [a._id, h + 1])),
      now,
      profile,
      festivalAt: (store, category, at) => festivalMultiplierAt(festivalsByCity[store.city], category, at),
      weatherFor: (store, category) => {
        const impact = deriveWeatherImpact(sunny.has(`${store.id}|${h}`) ? { condition: "Clear" } : null);
        return impact?.category === category ? impact.multiplier : 1;
      },
    });
    for (const area of areas) for (const category of categories) {
      const t = world.truth.get(`${area._id}|${category}|${h}`);
      const reading = readings.get(keyOf(area._id, category));
      const result = reading && detectWithModel({ reading, area, category, cfg: DEFAULT_CONFIG });
      samples.push({
        areaId: area._id, scale: area.scale, category, h, truth: t.isSurge, multiplier: t.multiplier, eventId: t.eventId, festival: t.festival, normal: t.normal,
        predicted: Boolean(result?.surgeDetected), score: result?.chance ?? -Infinity, severity: result?.severity ?? null, noVerdict: !result,
      });
    }
  }
  return samples;
}

/** The alerts production raises. */
function evaluateDetector(world) {
  const samples = collectTrainedSamples(world);
  const { alertAt, bigAt, bigUnits, sureAt } = require("../src/engine/ml/surge-models.json");
  // High and critical alerts change prices in the shop, so their precision counts apart.
  const strong = samples.map((x) => ({ ...x, predicted: x.severity === "high" || x.severity === "critical" }));
  return {
    ...summary(world, samples, samples.filter((x) => x.noVerdict).length),
    model: { version: SURGE_MODEL_VERSION, alertAt, bigAt, bigUnits, sureAt },
    strongAlerts: classificationMetrics(strong),
    ordinaryHours: classificationMetrics(samples.filter((x) => !x.festival)),
  };
}

async function evaluateRule(world) {
  const { samples, insufficient } = await collectDetectorSamples(world);
  return { ...summarize(world, samples, insufficient), ordinaryHours: classificationMetrics(samples.filter((x) => !x.festival)) };
}

/** Scores that need nothing but verdicts and a ranking. */
function summary(world, samples, insufficient) {
  const overall = classificationMetrics(samples);
  const auc = rocAuc(samples);
  const ap = averagePrecision(samples);

  // Recall by true surge size, and false-alarm rate by store volume.
  const bySize = [
    ["+50–100%", 1.5, 2],
    ["+100–200%", 2, 3],
    ["+200%+", 3, Infinity],
  ].map(([label, lo, hi]) => {
    const s = samples.filter((x) => x.truth && x.multiplier >= lo && x.multiplier < hi);
    return { label, n: s.length, recall: s.length ? s.filter((x) => x.predicted).length / s.length : null };
  });

  const byVolume = [
    ["< 2 units/h", 0, 2],
    ["2–8 units/h", 2, 8],
    ["8–25 units/h", 8, 25],
    ["25+ units/h", 25, Infinity],
  ].map(([label, lo, hi]) => {
    const s = samples.filter((x) => x.normal >= lo && x.normal < hi);
    const m = classificationMetrics(s);
    return { label, n: s.length, precision: m.precision, recall: m.recall, f1: m.f1, falsePositiveRate: m.falsePositiveRate };
  });

  const nearMiss = samples.filter((x) => !x.truth && x.multiplier > 1.1);
  const nearMissFpr = nearMiss.length ? nearMiss.filter((x) => x.predicted).length / nearMiss.length : null;

  // Event level: did we catch each injected surge at all, and how fast?
  const surgeEvents = world.events.filter((e) => e.kind === "surge");
  const caught = [];
  for (const ev of surgeEvents) {
    const hits = samples
      .filter((x) => x.areaId === ev.areaId && x.category === ev.category && x.h >= ev.startH && x.h < ev.endH && x.predicted)
      .map((x) => x.h);
    caught.push({ ev, detected: hits.length > 0, delayH: hits.length ? Math.min(...hits) - ev.startH : null });
  }
  const detected = caught.filter((c) => c.detected);
  const eventRecall = surgeEvents.length ? detected.length / surgeEvents.length : null;
  const firstHourRate = surgeEvents.length ? detected.filter((c) => c.delayH === 0).length / surgeEvents.length : null;

  // False-alarm episodes: runs of consecutive alerting hours with no true surge in them.
  let falseEpisodes = 0;
  for (const area of world.areas) {
    for (const category of world.categories) {
      const series = samples.filter((x) => x.areaId === area._id && x.category === category);
      let inRun = false, runHasTruth = false;
      for (const x of series) {
        if (x.predicted) {
          if (!inRun) { inRun = true; runHasTruth = false; }
          if (x.truth) runHasTruth = true;
        } else if (inRun) {
          if (!runHasTruth) falseEpisodes++;
          inRun = false;
        }
      }
      if (inRun && !runHasTruth) falseEpisodes++;
    }
  }
  const storeDays = world.areas.length * (world.days - world.warmupDays);
  return {
    windows: samples.length,
    coverage: 1 - insufficient / samples.length,
    overall: { ...overall, rocAuc: auc, averagePrecision: ap },
    bySize,
    byVolume,
    nearMissFalsePositiveRate: nearMissFpr,
    events: {
      surgeEvents: surgeEvents.length,
      eventRecall,
      caughtInFirstHour: firstHourRate,
      meanDelayHours: detected.length ? detected.reduce((a, c) => a + c.delayH, 0) / detected.length : null,
      falseAlarmEpisodes: falseEpisodes,
      falseAlarmsPerStoreDay: falseEpisodes / storeDays,
    },
  };
}

/** The rule's scores, plus how it would do at other settings. */
function summarize(world, samples, insufficient) {
  const base = summary(world, samples, insufficient);
  const surgeEvents = world.events.filter((e) => e.kind === "surge");
  // Same ranking test using the significance score instead of the surge %.
  const aucZ = rocAuc(samples.map((x) => ({ truth: x.truth, score: x.zScore ?? -Infinity })));
  const minZ = DEFAULT_CONFIG.defaults.minZScore;

  // The replay must reproduce the detector's own verdicts, or the what-if
  // tables below would describe a different rule.
  const baseThr = DEFAULT_CONFIG.defaults.surgePctThreshold;
  const mismatches = samples.filter((x) => replayRule(x, baseThr, minZ) !== x.predicted).length;
  if (mismatches) throw new Error(`detector replay disagrees with detectSurge() on ${mismatches} windows`);

  // Threshold sweep: other surge-% thresholds, everything else as configured.
  const sweep = [];
  for (let thr = 20; thr <= 200; thr += 10) {
    const m = classificationMetrics(samples.map((x) => ({ truth: x.truth, predicted: replayRule(x, thr, minZ) })));
    sweep.push({ threshold: thr, accuracy: m.accuracy, precision: m.precision, recall: m.recall, f1: m.f1, falsePositiveRate: m.falsePositiveRate });
  }
  const best = sweep.reduce((a, b) => (b.f1 > a.f1 ? b : a));

  // Significance sweep at the configured threshold: z = 0 means percentage only.
  const zSweep = [0, 1, 1.5, 2, 2.5, 3].map((z) => {
    const pred = samples.map((x) => ({ ...x, predicted: replayRule(x, baseThr, z) }));
    const m = classificationMetrics(pred);
    const caughtEvents = surgeEvents.filter((ev) => pred.some((x) => x.predicted && x.areaId === ev.areaId && x.category === ev.category && x.h >= ev.startH && x.h < ev.endH)).length;
    return { minZScore: z, accuracy: m.accuracy, precision: m.precision, recall: m.recall, f1: m.f1, eventRecall: surgeEvents.length ? caughtEvents / surgeEvents.length : null };
  });

  return {
    ...base,
    rule: { surgePctThreshold: DEFAULT_CONFIG.defaults.surgePctThreshold, minZScore: minZ },
    overall: { ...base.overall, rocAucSignificance: aucZ },
    thresholdSweep: sweep,
    bestThreshold: best,
    significanceSweep: zSweep,
  };
}

module.exports = { evaluateDetector, evaluateRule, collectTrainedSamples, collectDetectorSamples, summarize };
