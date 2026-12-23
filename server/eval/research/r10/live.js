/**
 * Round 10, step 5: the live dailyForecast.js, with and without its correction,
 * on real days its model never saw.
 *   python r10/export_days.py ...; node r10/live.js <r10 folder>/days.json <days of history>
 */
const shared = require("../../../src/engine/ml/sharedModels");
const { HistGradientBoosting } = require("../../../src/engine/ml/gbm");
const { models, cases } = JSON.parse(require("fs").readFileSync(process.argv[2]));
const KEEP = Number(process.argv[3]);
const loaded = models.map((m) => HistGradientBoosting.load(m));
let current;
shared.daily = { predict: (rows) => current.predict(rows) };
const { forecastDay, corrections } = require("../../../src/engine/dailyForecast");

const groups = {};
for (const { name, firstWeekday, days, counts, model, from, to } of cases) {
  current = loaded[model];
  const g = (groups[name.split(" ")[0]] ??= { with: 0, without: 0, sold: 0, on: 0, days: 0, chains: {} });
  for (const ahead of [1, 2]) for (let t = from; t < to; t++) {
    const start = Math.max(0, t - ahead + 1 - KEEP);
    const history = days.slice(start, t - ahead + 1);
    const weekday = (firstWeekday + start) % 7;
    const f = corrections(history, ahead, weekday);
    g.on += f.some((x) => x !== 1); g.days++;
    forecastDay(history, ahead, { firstWeekday: weekday }).forEach((row, s) => row.forEach((units, c) => {
      if (counts && !counts[t][s][c]) return; // sold out for much of the day
      const sold = days[t][s][c];
      const [a, b] = [Math.abs(units - sold), Math.abs(Math.round(units / f[c]) - sold)];
      g.with += a; g.without += b; g.sold += sold; g.chains[name] = (g.chains[name] ?? 0) + a - b;
    }));
  }
}
for (const [name, g] of Object.entries(groups)) {
  const d = Object.values(g.chains);
  console.log(`${KEEP} days, ${name}: accuracy ${(100 * (1 - g.without / g.sold)).toFixed(2)}% -> ${(100 * (1 - g.with / g.sold)).toFixed(2)}%, error ${(100 * (g.with / g.without - 1)).toFixed(2)}%, on for ${(100 * g.on / g.days).toFixed(0)}% of days; chains better ${d.filter((x) => x < 0).length}, worse ${d.filter((x) => x > 0).length}, same ${d.filter((x) => x === 0).length}`);
}
