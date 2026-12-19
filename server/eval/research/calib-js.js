// Diagnose dispersion estimators in the real JS pipeline (practice seeds only).
const path = require("path");
const S = process.argv[2];
const { buildWorld, mulberry32 } = require(path.join(S, "eval/syntheticWorld"));
const model = require(path.join(S, "src/engine/ml/demandForecastModel"));
const ens = require(path.join(S, "src/engine/ml/demandEnsemble"));
const { computeWeekendFactors } = require(path.join(S, "src/engine/velocity"));
const HOUR = 3600e3;
(async () => {
  const acc = {};
  for (const seed of [1, 2, 3]) {
    const world = buildWorld({ seed, days: 14 });
    Math.random = mulberry32(seed + 7);
    const base = { areas: world.areas, orders: world.orders, categories: world.categories, festivalsByCity: world.festivalsByCity };
    for (const day of [7, 9, 11, 13]) {
      const cutoff = world.start.getTime() + day * 24 * HOUR;
      const wf = {};
      for (const a of world.areas) wf[a._id] = computeWeekendFactors(world.orders.filter((o) => o.areaId === a._id && o.placedAt < cutoff), { referenceTime: new Date(cutoff) });
      const hourShares = model.computeHourShares({ ...base, now: cutoff, weekendFactorsByArea: wf });
      const tr = await model.buildTrainingRows({ ...base, now: cutoff, lookbackDays: 14, weekendFactorsByArea: wf, hourShares });
      const te = await model.buildTrainingRows({ ...base, now: cutoff + 24 * HOUR, lookbackDays: 1, weekendFactorsByArea: wf, hourShares });
      const fit = model.fitRows(tr, cutoff);
      const w = model.recencyWeights(tr, cutoff);
      const mu = ens.predictParts(fit.model, tr.map((r) => r.features)).map((p) => p.mean);
      const first = Math.min(...tr.map((r) => r.windowEnd.getTime()));
      const est = (filter, floor = 0.5, weighted = false) => {
        let s = 0, n = 0;
        tr.forEach((r, i) => {
          if (!filter(r, i)) return;
          const m = Math.max(mu[i], floor), ww = weighted ? w[i] : 1;
          s += ww * (((r.label - m) ** 2 - m) / (m * m)); n += ww;
        });
        return Math.max(0, s / n);
      };
      // Out-of-sample residuals: refit without the last 48 h, forecast those hours.
      const holdFrom = cutoff - 48 * HOUR;
      const early = tr.filter((r) => r.windowEnd.getTime() <= holdFrom);
      const late = tr.filter((r) => r.windowEnd.getTime() > holdFrom);
      const fit2 = model.fitRows(early, holdFrom);
      const muL = ens.predictParts(fit2.model, late.map((r) => r.features)).map((p) => p.mean);
      const oos = (floor, minMu = 0) => {
        let s = 0, n = 0;
        late.forEach((r, i) => { if (muL[i] < minMu) return; const m = Math.max(muL[i], floor); s += ((r.label - m) ** 2 - m) / (m * m); n++; });
        return Math.max(0, s / n);
      };
      const oosPooled = () => { let a = 0, b = 0; late.forEach((r, i) => { const m = Math.max(muL[i], 0.5); a += (r.label - m) ** 2 - m; b += m * m; }); return Math.max(0, a / b); };
      // Pick the dispersion whose implied hit rate on the held-out 48 h equals the observed one.
      const hitMatched = (rows, mus) => {
        const target = rows.reduce((a, r, i) => { const f = Math.max(0, Math.round(mus[i])); return a + (Math.abs(f - r.label) <= Math.max(2, 0.2 * f) ? 1 : 0); }, 0) / rows.length;
        const implied = (phi) => mus.reduce((a, m) => a + ens.hitProbability(m, phi), 0) / mus.length;
        if (implied(0) <= target) return 0;
        let lo = 0, hi = 2;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (implied(mid) > target) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
      };
      const phis = {
        "hit-matched OOS 48h": hitMatched(late, muL),
        "hit-matched in-sample": hitMatched(tr, mu),
        "OOS 48h": oos(0.5), "OOS 48h mu>=1": oos(0.5, 1), "OOS 48h mu>=2": oos(0.5, 2), "OOS pooled": oosPooled(),
        current: fit.model.dispersion,
        "mu>=1": est((r, i) => mu[i] >= 1),
        "mu>=2": est((r, i) => mu[i] >= 2),
        "skip first 5 days": est((r) => r.windowEnd.getTime() >= first + 5 * 24 * HOUR),
        "weighted": est(() => true, 0.5, true),
        "weighted mu>=1": est((r, i) => mu[i] >= 1, 0.5, true),
      };
      const pt = ens.predictParts(fit.model, te.map((r) => r.features));
      for (const [k, phi] of Object.entries(phis)) {
        const a = (acc[k] ||= { conf: 0, hit: 0, n: 0, phi: [], pairs: [] });
        a.phi.push(phi);
        te.forEach((r, i) => {
          const f = Math.max(0, Math.round(pt[i].mean));
          const c = ens.hitProbability(pt[i].mean, phi), h = Math.abs(f - r.label) <= Math.max(2, 0.2 * f) ? 1 : 0;
          a.conf += c; a.hit += h; a.pairs.push([c, h]);
          a.n++;
        });
      }
    }
  }
  for (const [k, a] of Object.entries(acc)) {
    const s = a.pairs.sort((x, y) => x[0] - y[0]); const t = Math.floor(s.length / 3);
    const terc = [s.slice(0, t), s.slice(t, 2 * t), s.slice(2 * t)].map((g) => `${(g.reduce((q, x) => q + x[0], 0) / g.length).toFixed(2)}/${(g.reduce((q, x) => q + x[1], 0) / g.length).toFixed(2)}`);
    const brier = s.reduce((q, x) => q + (x[0] - x[1]) ** 2, 0) / s.length;
    console.log(k.padEnd(22), "mean conf", (a.conf / a.n).toFixed(3), "hit", (a.hit / a.n).toFixed(3), "phi med", a.phi.sort()[Math.floor(a.phi.length / 2)].toFixed(3), "terciles conf/hit", terc.join(" "), "brier", brier.toFixed(4));
  }
})();
