// Error of each weekend-factor estimator vs the true lift, on benchmark worlds.
// usage: node weekend_factor_error.js [modes,csv] [serverDir]   -> results/v7/weekend_factor_error.json
const path = require("path");
const S = path.resolve(process.argv[3] || path.join(__dirname, "../.."));
const OUT = path.join(__dirname, "results/v7/weekend_factor_error.json");
const summary = {};
const { buildWorld } = require(S + "/eval/syntheticWorld");
const { estimate } = require("./weekend_estimators")(S);
const MODES = (process.argv[2] || "current,pooled,plain,defest,robust,robust+store,robust+eb,robust+ebstore").split(",");
const worlds = [["same lift", {}], ["varied 0.15/0.05", { weekendSpread: 0.15, weekendCategorySpread: 0.05 }], ["varied 0.25/0.1", { weekendSpread: 0.25, weekendCategorySpread: 0.1 }]];
for (const [wname, wopt] of worlds) {
  const err = Object.fromEntries(MODES.map((m) => [m, []]));
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = buildWorld({ seed, days: 14, ...wopt });
    const truth = Object.fromEntries(w.areas.map((a) => [a._id, Object.fromEntries(w.categories.map((c) => [c, w.weekendLift.get(`${a._id}|${c}`)]))]));
    for (const day of [7, 9, 11, 13]) {
      const cutoff = w.start.getTime() + day * 24 * 3600e3;
      for (const m of MODES) {
        const f = estimate(m, { areas: w.areas, orders: w.orders, cutoff, categories: w.categories, festivalsByCity: w.festivalsByCity, truth });
        for (const a of w.areas) for (const c of w.categories) err[m].push(Math.log((f[a._id]?.[c] ?? 1) / truth[a._id][c]));
      }
    }
  }
  console.log(`\n${wname}`);
  summary[wname] = {};
  for (const m of MODES) { const e = err[m]; const mean = e.reduce((p, q) => p + q, 0) / e.length; const rmse = Math.sqrt(e.reduce((p, q) => p + q * q, 0) / e.length); summary[wname][m] = { bias: mean, rmse }; console.log(`  ${m.padEnd(16)} bias ${(100 * mean).toFixed(1).padStart(5)}%  rmse ${(100 * rmse).toFixed(1).padStart(5)}%`); }
}
require("fs").writeFileSync(OUT, JSON.stringify(summary, null, 1));
