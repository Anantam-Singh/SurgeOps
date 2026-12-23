/**
 * Round 11: every way of moving stock in full, winners and losers alike.
 *   node r11/transferboard.js <out.csv> <name>=<files,comma separated> ...
 */
const fs = require("fs");
const [out, ...sets] = process.argv.slice(2);
const NAMES = {
  none: "No transfers", today: "Old rule and old choice of store", "trained alert": "Trained alert, old choice of store",
  "outlook, any store that can spare it": "Forecast, any store that can spare it", "outlook, nearest": "Forecast, nearest store", "outlook, fullest": "Forecast, fullest store",
  "outlook, best worth": "Forecast, most worth", "outlook, best worth, delivery time known": "Forecast, most worth, delivery time known", "outlook, best worth, rescue": "Forecast, most worth, plus moving food that would spoil",
  "SurgeOps itself": "In the app (most worth, keeps 15% reserve)", perfect: "Knowing the future (can't be beaten)",
};
const name = (m) => NAMES[m] ?? m.replace("SurgeOps itself", "In the app");
const lines = [["data", "method", "units_wanted", "units_sold", "units_short", "short_pct", "fewer_short_pct", "fewer_short_worst_network", "fewer_short_best_network", "units_wasted", "wasted_pct", "fewer_wasted_pct", "trips", "km", "km_per_trip", "units_moved", "units_per_trip", "sales_saved_per_trip", "short_warnings", "short_warnings_right_pct"]];
for (const set of sets) {
  const [label, list] = set.split("="), files = list.split(",").map((f) => JSON.parse(fs.readFileSync(f))), rows = [];
  for (const m of Object.keys(files[0])) {
    const r = {}; for (const f of files) for (const [k, v] of Object.entries(f[m])) r[k] = (r[k] ?? 0) + v;
    const base = files.reduce((a, f) => ({ short: a.short + f.none.short, wasted: a.wasted + f.none.wasted }), { short: 0, wasted: 0 }), each = files.map((f) => 100 * (1 - f[m].short / f.none.short));
    const wanted = r.sold + r.short;
    rows.push([label, name(m), wanted, r.sold, r.short, (100 * r.short) / wanted, 100 * (1 - r.short / base.short), Math.min(...each), Math.max(...each), r.wasted, (100 * r.wasted) / wanted, 100 * (1 - r.wasted / base.wasted),
      r.trips, r.km, r.trips ? r.km / r.trips : "", r.moved, r.trips ? r.moved / r.trips : "", r.trips ? (base.short - r.short) / r.trips : "", r.asked || "", r.asked ? (100 * r.right) / r.asked : ""]);
  }
  lines.push(...rows);
  console.log(`\n${label}: ${files.length} networks, ${Math.round(rows[0][2]).toLocaleString("en")} units wanted`);
  console.log(`${"".padEnd(56)}  short  short%   fewer (range)     wasted  fewer    trips  km/trip  units/trip  sales saved/trip`);
  for (const r of rows) console.log(r[1].padEnd(56), String(Math.round(r[4])).padStart(7), `${r[5].toFixed(2)}%`.padStart(7), `${r[6].toFixed(0)}%`.padStart(6), `(${r[7].toFixed(0)}-${r[8].toFixed(0)}%)`.padStart(9), String(Math.round(r[9])).padStart(9), `${r[11].toFixed(0)}%`.padStart(6), String(r[12]).padStart(8), ...[r[14], r[16], r[17]].map((v, i) => (v === "" ? "-" : v.toFixed(1)).padStart([8, 10, 12][i])));
}
fs.writeFileSync(out, lines.map((l) => l.map((v) => (typeof v === "number" ? +v.toFixed(2) : /,/.test(v) ? `"${v}"` : v)).join(",")).join("\n") + "\n");
