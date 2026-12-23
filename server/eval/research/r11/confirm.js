/**
 * Round 11, step 7: the app's own JavaScript on data no choice was made on.
 *   node r11/confirm.js <r11 folder> <r9 folder> <group>
 */
const fs = require("fs");
const path = require("path");
const { readSurge } = require("../../../src/engine/ml/surgeModel");
const [DIR, R9, GROUP] = process.argv.slice(2);
const columns = JSON.parse(fs.readFileSync(path.join(DIR, "columns.json"))), W = columns.length, at = (n) => columns.indexOf(n), X0 = at("normalNow");
const cities = JSON.parse(fs.readFileSync(path.join(R9, "meta.json"))).cities, names = [...new Set(cities)].sort((a, b) => a - b);
const GROUPS = {
  "Official benchmark (42, 1, 2)": { files: [42, 1, 2].map((s) => `plain-${s}`) },
  "New benchmark worlds": { files: [11, 12, 13].map((s) => `plain-${s}`) },
  "New varied worlds": { files: [161, 162, 163, 164, 165, 166, 167, 168].map((s) => `gen-${s}`) },
  "China, unseen cities": { files: cities.map((c, n) => [n, names.indexOf(c) % 4]).filter(([, g]) => g === 3).map(([n]) => `china-${n}`), from: 62 * 24 },
  "US chain, autumn": { files: ["us-autumn"] },
  "US shops, Sep-Dec": { files: ["us-year"], from: 238 * 24 },
};
const { files, from = 0 } = GROUPS[GROUP];
const tally = () => ({ tp: 0, fp: 0, fn: 0, tn: 0, big: 0, bigHit: 0, units: 0, unitsHit: 0, events: new Map() });
const sets = { rule: tally(), model: tally(), sure: tally(), ruleOrdinary: tally(), modelOrdinary: tally() };
function add(s, truth, flag, extra, event) {
  s[truth ? (flag ? "tp" : "fn") : flag ? "fp" : "tn"]++;
  if (!truth) return;
  s.units += extra; if (flag) s.unitsHit += extra;
  if (extra >= 5) { s.big++; if (flag) s.bigHit++; }
  if (event) s.events.set(event, s.events.get(event) || flag);
}
for (const f of files) {
  const b = fs.readFileSync(path.join(DIR, `${f}.f32`)), a = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  for (let i = 0; i < a.length; i += W) {
    const v = (n) => a[i + at(n)]; if (v("hour") < from) continue;
    const r = readSurge(Array.from(a.subarray(i + X0, i + W))), truth = v("surgeNow") > 0, extra = (v("multiplier") - 1) * v("true0"), ev = v("event") > 0 && `${f}|${v("store")}|${v("category")}|${v("event")}`;
    add(sets.rule, truth, v("rule") > 0, extra, ev); add(sets.model, truth, r.surging, extra, ev); add(sets.sure, truth, r.sure, extra, ev);
    if (!v("festival")) { add(sets.ruleOrdinary, truth, v("rule") > 0, extra, ev); add(sets.modelOrdinary, truth, r.surging, extra, ev); }
  }
}
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const line = (s) => { const p = s.tp / (s.tp + s.fp), r = s.tp / (s.tp + s.fn), hit = [...s.events.values()]; return `precision ${pct(p)} recall ${pct(r)} F1 ${pct((2 * p * r) / (p + r))} accuracy ${pct((s.tp + s.tn) / (s.tp + s.tn + s.fp + s.fn))} | big surges ${pct(s.bigHit / s.big)} extra units ${pct(s.unitsHit / s.units)} surges noticed ${pct(hit.filter(Boolean).length / hit.length)}`; };
console.log(`${GROUP}: ${sets.rule.tp + sets.rule.fn} surge hours\n  rule   ${line(sets.rule)}\n  model  ${line(sets.model)}\n  sure   ${line(sets.sure)}` + (GROUP.includes("world") || GROUP.includes("bench") ? `\n  without festival hours:\n  rule   ${line(sets.ruleOrdinary)}\n  model  ${line(sets.modelOrdinary)}` : ""));
