/**
 * report.js
 * Turns evaluation results into a Markdown report (scorecard first, details after).
 */

const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(d)}%`);
const num = (x, d = 2) => (x == null || !Number.isFinite(x) ? "—" : x.toFixed(d));
const signedPct = (x) => (x == null || !Number.isFinite(x) ? "—" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);

function table(headers, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

// Plain-language grade for a 0..1 score where higher is better.
function grade(x, [good, ok]) {
  if (x == null || !Number.isFinite(x)) return "—";
  return x >= good ? "good" : x >= ok ? "fair" : "weak";
}

function scorecard({ detector, forecast }) {
  const rows = [];
  if (detector) {
    const o = detector.overall;
    rows.push(["Surge detector", "Accuracy", pct(o.accuracy), grade(o.accuracy, [0.95, 0.9])]);
    rows.push(["Surge detector", "Precision (alerts that were real surges)", pct(o.precision), grade(o.precision, [0.8, 0.6])]);
    rows.push(["Surge detector", "Recall (surge hours caught)", pct(o.recall), grade(o.recall, [0.8, 0.6])]);
    rows.push(["Surge detector", "F1", pct(o.f1), grade(o.f1, [0.8, 0.6])]);
    rows.push(["Surge detector", "ROC-AUC", num(o.rocAuc, 3), grade(o.rocAuc, [0.9, 0.8])]);
    rows.push(["Surge detector", "Surge events caught (any hour)", pct(detector.events.eventRecall), grade(detector.events.eventRecall, [0.9, 0.75])]);
  }
  if (forecast && !forecast.skipped) {
    const m = forecast.model;
    rows.push(["Demand forecast (ML)", "Forecast accuracy (1 − WAPE)", pct(m.forecastAccuracy), grade(m.forecastAccuracy, [0.8, 0.65])]);
    rows.push(["Demand forecast (ML)", "Hit rate (within ±20% or ±2 units)", pct(m.withinTolerance), grade(m.withinTolerance, [0.75, 0.6])]);
    rows.push(["Demand forecast (ML)", "R²", num(m.r2, 3), grade(m.r2, [0.8, 0.6])]);
    rows.push(["Demand forecast (ML)", `Skill vs best naive (${forecast.bestBaseline.name})`, signedPct(1 - m.mae / forecast.bestBaseline.mae), grade(1 - m.mae / forecast.bestBaseline.mae, [0.1, 0])]);
    if (forecast.earlyWarning) {
      const ew = forecast.earlyWarning.model;
      rows.push(["Demand forecast (ML)", "Surge early-warning F1 (next hour)", pct(ew.f1), grade(ew.f1, [0.7, 0.5])]);
    }
  }
  return table(["Component", "Metric", "Score", "Verdict"], rows);
}

/** The alerts production raises, next to the rule they replaced. */
function trainedSection(d, rule) {
  const { model: m } = d;
  const parts = [`## Surge alerts (trained model \`${m.version}\`)\n`];
  parts.push(`Boosted trees give the chance that a store is surging in a category, from its last hours, what is normal for it, its other categories and the other stores. An alert needs a chance of ${pct(m.alertAt, 0)}, or ${pct(m.bigAt, 0)} when at least ${m.bigUnits} units an hour more than normal are at stake. High and critical alerts, which change prices in the shop, need ${pct(m.sureAt, 0)}. The model was taught on other shops (\`eval/research/r11\`), never on this benchmark's worlds.\n`);
  parts.push(`Scored ${d.windows.toLocaleString()} store × category × hour windows; it had enough history for ${pct(d.coverage)} of them.\n`);
  const row = (name, f) => [name, f(d), ...(rule ? [f(rule)] : [])];
  parts.push(table(
    ["Metric", "Trained model", ...(rule ? ["Old rule"] : [])],
    [
      row("Precision (alerts that were real surges)", (x) => pct(x.overall.precision)),
      row("Recall (surge hours caught)", (x) => pct(x.overall.recall)),
      row("F1", (x) => pct(x.overall.f1)),
      row("Accuracy", (x) => pct(x.overall.accuracy)),
      row("Surge hours caught / missed / false alarms", (x) => `${x.overall.tp} / ${x.overall.fn} / ${x.overall.fp}`),
      row("ROC-AUC", (x) => num(x.overall.rocAuc, 3)),
      row("PR-AUC (avg precision)", (x) => num(x.overall.averagePrecision, 3)),
      row("Precision outside festivals", (x) => pct(x.ordinaryHours.precision)),
      row("Recall outside festivals", (x) => pct(x.ordinaryHours.recall)),
      row("Surges caught in any hour", (x) => pct(x.events.eventRecall)),
      row("Surges caught in the first hour", (x) => pct(x.events.caughtInFirstHour)),
      row("False alarms per store per day", (x) => num(x.events.falseAlarmsPerStoreDay, 2)),
      row("Near misses (+15–45%) wrongly flagged", (x) => pct(x.nearMissFalsePositiveRate)),
      ...d.bySize.map((b, i) => [`Recall for rises of ${b.label}`, pct(b.recall), ...(rule ? [pct(rule.bySize[i].recall)] : [])]),
    ]
  ));
  parts.push(`\nHigh and critical alerts alone: precision ${pct(d.strongAlerts.precision)}, recall ${pct(d.strongAlerts.recall)}.\n`);
  parts.push(`Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.\n`);
  return parts.join("\n");
}

function ruleSection(d) {
  const o = d.overall;
  const parts = [];
  parts.push(`## The old rule, in detail (surge ≥ +${d.rule.surgePctThreshold}% and z ≥ ${d.rule.minZScore})\n`);
  parts.push(`Still used for stores with less than five days of sales.\n`);
  parts.push(`An alert needs demand to be at least +${d.rule.surgePctThreshold}% above normal **and** at least ${d.rule.minZScore} standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.\n`);
  parts.push(`Scored ${d.windows.toLocaleString()} store × category × hour windows. The detector could give a verdict for ${pct(d.coverage)} of them (the rest had no baseline history, which counts as "no alert").\n`);
  parts.push(table(
    ["", "Actually surge", "Actually normal"],
    [
      ["**Alert raised**", `${o.tp} (true positive)`, `${o.fp} (false alarm)`],
      ["**No alert**", `${o.fn} (missed)`, `${o.tn} (true negative)`],
    ]
  ));
  parts.push("");
  parts.push(table(
    ["Metric", "Value", "Meaning"],
    [
      ["Accuracy", pct(o.accuracy), "share of all windows judged correctly (inflated by the many normal hours)"],
      ["Precision", pct(o.precision), "when it alerts, how often it is a real surge"],
      ["Recall", pct(o.recall), "share of real surge hours it alerts on"],
      ["F1", pct(o.f1), "balance of precision and recall"],
      ["Specificity", pct(o.specificity), "normal hours correctly left alone"],
      ["Balanced accuracy", pct(o.balancedAccuracy), "mean of recall and specificity"],
      ["MCC", num(o.mcc, 3), "−1…1, robust to class imbalance"],
      ["ROC-AUC (surge %)", num(o.rocAuc, 3), "how well surge % alone ranks surge hours above normal ones"],
      ["ROC-AUC (significance score)", num(o.rocAucSignificance, 3), "same, using the z-score"],
      ["PR-AUC (avg precision)", num(o.averagePrecision, 3), "threshold-free precision/recall quality"],
    ]
  ));
  parts.push(`\n### Events\n`);
  const e = d.events;
  parts.push(table(
    ["Metric", "Value"],
    [
      ["Injected surge events", e.surgeEvents],
      ["Caught (alert in any hour of the event)", pct(e.eventRecall)],
      ["Caught in the first hour", pct(e.caughtInFirstHour)],
      ["Mean delay to first alert", e.meanDelayHours == null ? "—" : `${num(e.meanDelayHours, 2)} h`],
      ["False-alarm episodes", e.falseAlarmEpisodes],
      ["False alarms per store per day", num(e.falseAlarmsPerStoreDay, 2)],
      ["Near-miss bumps (+15–45%) wrongly flagged", pct(d.nearMissFalsePositiveRate)],
    ]
  ));
  parts.push(`\n### Recall by surge size\n`);
  parts.push(table(["True increase", "Surge hours", "Recall"], d.bySize.map((b) => [b.label, b.n, pct(b.recall)])));
  parts.push(`\n### By store volume (normal units per hour)\n`);
  parts.push(table(
    ["Volume", "Windows", "Precision", "Recall", "F1", "False-alarm rate"],
    d.byVolume.map((v) => [v.label, v.n, pct(v.precision), pct(v.recall), pct(v.f1), pct(v.falsePositiveRate, 2)])
  ));
  parts.push(`\n### Threshold sweep\n`);
  parts.push(`Same detector, different surge-% thresholds. The current setting is +${d.rule.surgePctThreshold}%; best F1 here is at **+${d.bestThreshold.threshold}%** (F1 ${pct(d.bestThreshold.f1)}).\n`);
  parts.push(table(
    ["Threshold", "Accuracy", "Precision", "Recall", "F1", "False-alarm rate"],
    d.thresholdSweep
      .filter((s) => s.threshold <= 150)
      .map((s) => [`+${s.threshold}%${s.threshold === d.rule.surgePctThreshold ? " (current)" : ""}`, pct(s.accuracy), pct(s.precision), pct(s.recall), pct(s.f1), pct(s.falsePositiveRate, 2)])
  ));
  parts.push(`\n### Significance check strictness\n`);
  parts.push(`At the +${d.rule.surgePctThreshold}% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.\n`);
  parts.push(table(
    ["Min z-score", "Accuracy", "Precision", "Recall", "F1", "Surge events caught"],
    d.significanceSweep.map((g) => [
      `${g.minZScore}${g.minZScore === d.rule.minZScore ? " (current)" : g.minZScore === 0 ? " (percentage only)" : ""}`,
      pct(g.accuracy), pct(g.precision), pct(g.recall), pct(g.f1), pct(g.eventRecall),
    ])
  ));
  return parts.join("\n");
}

function forecastSection(f, title) {
  if (f.skipped) return `## ${title}\n\nSkipped: ${f.reason}\n`;
  const parts = [`## ${title}\n`];
  if (f.setup.origins) {
    parts.push(`Rolling-origin backtest: ${f.setup.origins.length} retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. ${f.setup.totalTestPredictions.toLocaleString()} hourly predictions in total.\n`);
  } else {
    parts.push(`Chronological hold-out: first ${pct(f.setup.trainFraction, 0)} of each store's history trains (${f.setup.trainRows} of ${f.setup.availableTrainRows} rows sampled), the rest is forecast — ${f.setup.testRows} hourly predictions over ${f.setup.stores} stores.\n`);
  }
  const row = (name, m) => [name, num(m.mae), num(m.rmse), pct(m.wape), pct(m.forecastAccuracy), pct(m.withinTolerance), num(m.r2, 3), num(m.bias)];
  parts.push(table(
    ["Forecaster", "MAE", "RMSE", "WAPE", "Accuracy (1−WAPE)", "Hit rate ±20%/±2", "R²", "Bias"],
    [
      row("**ML model (two boosters, averaged)**", f.model),
      row("Naive: same as last hour", f.baselines.lastHour),
      row("Naive: same hour yesterday", f.baselines.sameHourYesterday),
      row("Naive: 5-day same-hour median", f.baselines.median5d),
      ...(f.oracle ? [row("*Oracle: knows the true rate (best achievable)*", f.oracle)] : []),
    ]
  ));
  parts.push(`\nMean actual demand: ${num(f.model.meanActual)} units/hour. Bias > 0 means over-forecasting.\n`);
  if (f.oracle) {
    parts.push(`Hourly order counts are noisy, so even a perfect model has MAE ≈ ${num(f.oracle.mae)} (the oracle row). The model captures **${signedPct(f.achievableGainCaptured)}** of the possible improvement from the best naive forecast (${num(f.bestBaseline.mae)}) down to that floor.\n`);
  }
  parts.push(`**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour ${signedPct(f.skill.vsLastHour)}, vs same hour yesterday ${signedPct(f.skill.vsSameHourYesterday)}, vs 5-day median ${signedPct(f.skill.vsMedian5d)}.\n`);

  if (f.withoutSpikes && f.withoutSpikes.spikeHours > 0) {
    const w = f.withoutSpikes;
    parts.push(`### Without burst hours\n`);
    parts.push(`${w.spikeHours} test hours are bursts (more than 10× the store's normal level and at least 20 units, up to ${w.largestSpike} units in one hour). They are ${pct(w.spikeShareOfUnits)} of all units sold in the test period, so they dominate the numbers above. These are typically "Simulate surge" or test bursts, which no forecaster can anticipate. With them excluded:\n`);
    parts.push(table(
      ["Forecaster", "MAE", "RMSE", "WAPE", "Accuracy (1−WAPE)", "Hit rate ±20%/±2", "R²", "Bias"],
      [
        row("**ML model (two boosters, averaged)**", w.model),
        row("Naive: same as last hour", w.baselines.lastHour),
        row("Naive: same hour yesterday", w.baselines.sameHourYesterday),
        row("Naive: 5-day same-hour median", w.baselines.median5d),
      ]
    ));
    parts.push(`\nSkill vs best naive (${w.bestBaseline.name}): ${signedPct(1 - w.model.mae / w.bestBaseline.mae)}. Mean actual demand without bursts: ${num(w.model.meanActual)} units/hour.\n`);
  }

  if (f.surgeHours) {
    parts.push(`### During surges vs normal hours\n`);
    parts.push(table(
      ["Hours", "n", "Model MAE", "Model bias", "Model accuracy", "Last-hour MAE"],
      [
        ["Surge hours", f.surgeHours.model?.n ?? 0, num(f.surgeHours.model?.mae), num(f.surgeHours.model?.bias), pct(f.surgeHours.model?.forecastAccuracy), num(f.surgeHours.lastHour?.mae)],
        ["Normal hours", f.normalHours.model?.n ?? 0, num(f.normalHours.model?.mae), num(f.normalHours.model?.bias), pct(f.normalHours.model?.forecastAccuracy), num(f.normalHours.lastHour?.mae)],
      ]
    ));
    parts.push(`\nNegative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.\n`);
  }

  if (f.earlyWarning) {
    parts.push(`### Surge early warning (what-if)\n`);
    parts.push(`Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (\`engine/recommender/transferPlanner.js\`).\n`);
    const ew = (name, m) => [name, pct(m.precision), pct(m.recall), pct(m.f1), pct(m.accuracy)];
    parts.push(table(["Flag source", "Precision", "Recall", "F1", "Accuracy"], [ew("ML forecast", f.earlyWarning.model), ew("Last hour persists", f.earlyWarning.lastHourPersistence)]));
    parts.push("");
  }

  parts.push(`### By category\n`);
  parts.push(table(
    ["Category", "n", "MAE", "Accuracy (1−WAPE)", "R²"],
    Object.entries(f.byCategory).map(([c, m]) => [c, m.n, num(m.mae), pct(m.forecastAccuracy), num(m.r2, 3)])
  ));

  const c = f.confidence;
  parts.push(`\n### Is the model's confidence meaningful?\n`);
  if (c.overall?.hitRate != null) {
    parts.push(`Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **${pct(c.overall.meanConfidence)}** vs actual hit rate **${pct(c.overall.hitRate)}**.\n`);
  }
  parts.push(`Spearman correlation between confidence and error: absolute error **${num(c.spearmanConfidenceVsError, 3)}**, relative error **${num(c.spearmanConfidenceVsRelativeError, 3)}**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.\n`);
  parts.push(table(
    ["Confidence tercile", "Mean confidence", "Actual hit rate", "MAE", "WAPE"],
    [["Low", c.low], ["Mid", c.mid], ["High", c.high]].map(([name, t]) => [name, pct(t.meanConfidence, 0), pct(t.hitRate, 0), num(t.mae), pct(t.wape)])
  ));

  parts.push(`\n### What the model relies on (feature importance)\n`);
  parts.push(table(["Feature", "Importance"], f.featureImportance.map((x) => [x.name, pct(x.importance)])));
  return parts.join("\n");
}

function buildMarkdown({ meta, detector, rule, forecast, realForecast }) {
  const out = [];
  out.push(`# SurgeOps model evaluation\n`);
  out.push(`Generated ${meta.generatedAt} · model \`${meta.modelVersion}\` · benchmark seed ${meta.seed} · ${meta.days} days × ${meta.stores} stores × 3 categories\n`);
  if (detector || forecast) {
    out.push(`## Scorecard (synthetic benchmark with known surges)\n`);
    out.push(scorecard({ detector, forecast }));
    out.push(`\nVerdicts are rough rules of thumb for hourly retail demand, not formal standards.\n`);
  }
  out.push(`## How this was measured\n`);
  out.push([
    "- **Benchmark data:** seeded synthetic order history with Poisson noise, a daily demand curve, weekend uplift, stores from 0.5× to 8× volume, a 36-hour festival, sunny-weather beverage lifts, and injected events of **known** size. About 65% of events are real surges (+50% to +300%) and 35% are near-miss bumps (+15% to +45%) that must not be flagged.",
    "- **Ground truth:** an hour counts as a surge when true demand is ≥ 1.5× that store's normal for that hour (the spec's \"more than 50%\" rule).",
    "- **What's tested:** the production code itself: `readNetwork()` and `detectWithModel()` for the alerts, `detectSurge()` for the old rule, and the forecast model's own row builder, training window and model settings from `engine/ml/demandForecastModel.js`.",
    "- **No leakage:** the forecaster is always scored on hours after its training cutoff.",
  ].join("\n"));
  out.push("");
  if (detector) out.push(trainedSection(detector, rule), "");
  if (rule) out.push(ruleSection(rule), "");
  if (forecast) out.push(forecastSection(forecast, "Demand forecast model — synthetic benchmark"), "");
  if (realForecast) out.push(forecastSection(realForecast, "Demand forecast model — your MongoDB orders"), "");
  return out.join("\n");
}

module.exports = { buildMarkdown, scorecard };
