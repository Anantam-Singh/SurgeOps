// Candidate weekend-factor estimators (research only). Each returns { areaId: { category: factor } }.
const path = require("path");
module.exports = (SERVER) => {
  const model = require(path.join(SERVER, "src/engine/ml/demandForecastModel"));
  const { computeWeekendFactors, isWeekend } = require(path.join(SERVER, "src/engine/velocity"));
  const { robustLevel, LEVEL_TRIM_Z } = require(path.join(SERVER, "src/engine/ml/features"));
  const HOUR = 3600e3, DAYS = 14;
  const festMult = (festivals, category, t) => {
    let best = 1;
    for (const f of festivals) if (t >= f.startDate && t <= f.endDate) for (const i of f.categoryImpacts) if (i.category === category && i.multiplier > best) best = i.multiplier;
    return best;
  };
  // Hourly units per area/category over complete days of the 14-day window (first partial day skipped).
  function hourly(areas, orders, cutoff) {
    const today = new Date(cutoff); today.setHours(0, 0, 0, 0);
    const from = new Date(today); from.setDate(from.getDate() - DAYS);
    const out = new Map();
    for (const a of areas) out.set(a._id.toString(), { first: Infinity, units: new Map() });
    for (const o of orders) {
      const t = new Date(o.placedAt);
      if (t < from || t >= today) continue;
      const s = out.get(o.areaId.toString()); if (!s) continue;
      const day = new Date(t); day.setHours(0, 0, 0, 0); s.first = Math.min(s.first, day.getTime());
      const h = new Date(t); h.setMinutes(0, 0, 0);
      for (const it of o.items) { const k = `${it.category}|${h.getTime()}`; s.units.set(k, (s.units.get(k) || 0) + it.qty); }
    }
    return { today, from, out };
  }
  // Per area/category: weekday and weekend levels (robust or plain), plus units and day counts for variances.
  function levels(areas, orders, cutoff, { categories, festivalsByCity, shares, trimZ = LEVEL_TRIM_Z, defest = true }) {
    const { today, from, out } = hourly(areas, orders, cutoff);
    const res = {};
    for (const a of areas) {
      const id = a._id.toString(), s = out.get(id);
      if (s.first === Infinity) continue;
      const start = new Date(s.first); if (s.first > from.getTime()) start.setDate(start.getDate() + 1);
      const fest = festivalsByCity[a.city] || [];
      res[id] = {};
      for (const c of categories) {
        const g = { we: { u: [], e: [], days: new Map() }, wd: { u: [], e: [], days: new Map() } };
        for (let t = start.getTime(); t < today.getTime(); t += HOUR) {
          const d = new Date(t), grp = isWeekend(d) ? g.we : g.wd;
          const u = (s.units.get(`${c}|${t}`) || 0) / (defest ? festMult(fest, c, new Date(t + HOUR / 2)) : 1);
          const e = shares[c][d.getHours()];
          grp.u.push(u); grp.e.push(e);
          const dk = new Date(t); dk.setHours(0, 0, 0, 0);
          const day = grp.days.get(dk.getTime()) || grp.days.set(dk.getTime(), { u: 0, e: 0 }).get(dk.getTime());
          day.u += u; day.e += e;
        }
        if (!g.we.u.length || g.wd.u.length < 48) continue;
        const L = (x) => (trimZ === null ? x.u.reduce((p, q) => p + q, 0) / x.e.reduce((p, q) => p + q, 0) : robustLevel(x.u, x.e, trimZ));
        const we = L(g.we), wd = L(g.wd);
        if (!(we > 0) || !(wd > 0)) continue;
        res[id][c] = { we, wd, U: { we: g.we.u.reduce((p, q) => p + q, 0), wd: g.wd.u.reduce((p, q) => p + q, 0) }, n: { we: g.we.days.size, wd: g.wd.days.size },
          dayRatios: { we: [...g.we.days.values()].map((x) => x.u / (we * x.e)), wd: [...g.wd.days.values()].map((x) => x.u / (wd * x.e)) } };
      }
    }
    return res;
  }
  const clamp = (f) => Math.round(Math.min(2, Math.max(0.5, f)) * 1000) / 1000;
  const toFactors = (lv, fn) => Object.fromEntries(Object.entries(lv).map(([id, cats]) => [id, Object.fromEntries(Object.entries(cats).map(([c, x]) => [c, clamp(fn(x, id, c))]))]));
  // Empirical-Bayes shrinkage of log factors across stores, per category (method of moments).
  function shrink(lv, { storeLevel = false, categories }) {
    // optional store-level pooling: one factor per store from summed levels
    const est = {}; // id -> c -> { y: log f, v: sampling variance }
    const allExtra = [];
    for (const [id, cats] of Object.entries(lv)) for (const x of Object.values(cats)) for (const k of ["we", "wd"]) {
      const lr = x.dayRatios[k].filter((r) => r > 0).map(Math.log); if (lr.length > 1) { const m = lr.reduce((p, q) => p + q, 0) / lr.length; allExtra.push(lr.reduce((p, q) => p + (q - m) ** 2, 0) / (lr.length - 1)); }
    }
    const dayVar = allExtra.length ? allExtra.sort((p, q) => p - q)[Math.floor(allExtra.length / 2)] : 0; // median day-level log variance (incl. Poisson)
    for (const [id, cats] of Object.entries(lv)) {
      est[id] = {};
      if (storeLevel) {
        const xs = Object.values(cats); if (!xs.length) continue;
        const we = xs.reduce((p, x) => p + x.we, 0), wd = xs.reduce((p, x) => p + x.wd, 0);
        const n = xs[0].n;
        const v = (dayVar / n.we + dayVar / n.wd) / xs.length;
        for (const c of Object.keys(cats)) est[id][c] = { y: Math.log(we / wd), v };
      } else for (const [c, x] of Object.entries(cats)) est[id][c] = { y: Math.log(x.we / x.wd), v: dayVar / x.n.we + dayVar / x.n.wd };
    }
    const out = {};
    for (const c of categories) {
      const pts = Object.entries(est).filter(([, e]) => e[c]).map(([id, e]) => [id, e[c]]);
      if (!pts.length) continue;
      const ys = pts.map(([, e]) => e.y), vs = pts.map(([, e]) => e.v);
      const mu = ys.reduce((p, q) => p + q, 0) / ys.length;
      const tot = ys.reduce((p, q) => p + (q - mu) ** 2, 0) / Math.max(1, ys.length - 1);
      const tau2 = Math.max(0, tot - vs.reduce((p, q) => p + q, 0) / vs.length);
      for (const [id, e] of pts) {
        const w = pts.length < 3 ? 1 : tau2 / (tau2 + e.v);
        (out[id] ||= {})[c] = clamp(Math.exp(mu + w * (e.y - mu)));
      }
    }
    return { factors: out, dayVar };
  }
  // Hierarchical empirical Bayes: each category's log factor is pulled toward its store's
  // factor by how much categories really differ (between-category variance vs noise), and
  // with "+all" each store's factor toward the all-store mean the same way.
  function hier(lv, { categories, acrossStores = false }) {
    const groups = []; // per store-cat-group: sample var of log day ratios and expected Poisson part
    for (const cats of Object.values(lv)) for (const x of Object.values(cats)) for (const k of ["we", "wd"]) {
      const lr = x.dayRatios[k].filter((r) => r > 0).map(Math.log);
      if (lr.length < 2) continue;
      const m = lr.reduce((p, q) => p + q, 0) / lr.length;
      groups.push(lr.reduce((p, q) => p + (q - m) ** 2, 0) / (lr.length - 1) - lr.length / x.U[k]);
    }
    const extra = groups.length ? Math.max(0, groups.sort((p, q) => p - q)[Math.floor(groups.length / 2)]) : 0;
    const varOf = (x) => 1 / Math.max(1, x.U.we) + 1 / Math.max(1, x.U.wd) + extra * (1 / x.n.we + 1 / x.n.wd);
    // level 1: categories within a store
    const stores = {};
    let within = 0, withinN = 0, noise = 0, noiseN = 0;
    for (const [id, cats] of Object.entries(lv)) {
      const xs = Object.entries(cats); if (!xs.length) continue;
      const Y = Math.log(xs.reduce((p, [, x]) => p + x.we, 0) / xs.reduce((p, [, x]) => p + x.wd, 0));
      const ys = xs.map(([c, x]) => ({ c, y: Math.log(x.we / x.wd), v: varOf(x) }));
      stores[id] = { Y, V: 1 / ys.reduce((p, e) => p + 1 / e.v, 0), ys };
      if (ys.length > 1) { const m = ys.reduce((p, e) => p + e.y, 0) / ys.length; within += ys.reduce((p, e) => p + (e.y - m) ** 2, 0) / (ys.length - 1); withinN++; }
      for (const e of ys) { noise += e.v; noiseN++; }
    }
    const tauC = withinN ? Math.max(0, within / withinN - noise / noiseN) : 0;
    // level 2: stores toward the all-store mean
    const ids = Object.keys(stores);
    let mu = 0, tauS = Infinity;
    if (acrossStores && ids.length >= 3) {
      const Ys = ids.map((id) => stores[id].Y);
      mu = Ys.reduce((p, q) => p + q, 0) / Ys.length;
      tauS = Math.max(0, Ys.reduce((p, q) => p + (q - mu) ** 2, 0) / (Ys.length - 1) - ids.reduce((p, id) => p + stores[id].V, 0) / ids.length);
    }
    const out = {};
    for (const id of ids) {
      const st = stores[id];
      const Ys = acrossStores && ids.length >= 3 ? mu + (tauS / (tauS + st.V)) * (st.Y - mu) : st.Y;
      out[id] = Object.fromEntries(st.ys.map((e) => [e.c, clamp(Math.exp(Ys + (tauC / (tauC + e.v)) * (e.y - st.Y)))]));
    }
    return { factors: out, tauC, tauS, extra };
  }
  function estimate(mode, { areas, orders, cutoff, categories, festivalsByCity, truth }) {
    const base = {};
    for (const a of areas) { const id = a._id.toString(); base[id] = computeWeekendFactors(orders.filter((o) => o.areaId.toString() === id && new Date(o.placedAt).getTime() < cutoff), { referenceTime: new Date(cutoff) }); }
    if (mode === "current") return base;
    if (mode === "oracle") return truth;
    if (mode === "pooled") { const cats = {}; for (const f of Object.values(base)) for (const [c, v] of Object.entries(f)) (cats[c] ||= []).push(v); const med = Object.fromEntries(Object.entries(cats).map(([c, v]) => [c, v.sort((x, y) => x - y)[Math.floor(v.length / 2)]])); return Object.fromEntries(areas.map((a) => [a._id.toString(), med])); }
    const shares = model.computeHourShares({ areas, orders, categories, now: cutoff, weekendFactorsByArea: base, festivalsByCity });
    const [kind, ...opts] = mode.split("+");
    const lv = levels(areas, orders, cutoff, { categories, festivalsByCity, shares, trimZ: kind === "plain" || kind === "defest" ? null : LEVEL_TRIM_Z, defest: kind !== "plain" });
    if (opts.includes("hier")) return hier(lv, { categories, acrossStores: opts.includes("all") }).factors;
    if (opts.includes("eb") || opts.includes("ebstore")) return shrink(lv, { storeLevel: opts.includes("ebstore"), categories }).factors;
    if (opts.includes("store")) return toFactors(lv, (x, id) => { const xs = Object.values(lv[id]); return xs.reduce((p, y) => p + y.we, 0) / xs.reduce((p, y) => p + y.wd, 0); });
    return toFactors(lv, (x) => x.we / x.wd);
  }
  return { estimate, levels, shrink, hier };
};
