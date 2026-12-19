import React, { useEffect, useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { capitalize, featureLabel, timeAgo } from "../../lib/format";
import { Zap, Play, RefreshCw, Brain } from "lucide-react";

/**
 * Left: generate a burst of orders for one store so the detector has something
 * to catch, or just re-run a detection sweep.
 * Right: what the ML demand-forecast model currently knows.
 */
export const ControlPanel = ({ categories }) => {
  const { areas, mlStatus, busy, simulateSurge, runDetection, retrainModel } = usePlatform();

  const [areaId, setAreaId] = useState("");
  const [category, setCategory] = useState("");
  const [orders, setOrders] = useState(40);
  const [minutes, setMinutes] = useState(30);
  const [withBaseline, setWithBaseline] = useState(true);
  const [message, setMessage] = useState(null); // { tone: "ok" | "error", text }

  // Default the selects once data arrives.
  useEffect(() => {
    if (!areaId && areas.length) setAreaId(areas[0]._id);
  }, [areas, areaId]);
  useEffect(() => {
    if (!category && categories.length) setCategory(categories[0]);
  }, [categories, category]);

  const run = async (fn, describe) => {
    setMessage(null);
    try {
      const result = await fn();
      setMessage({ tone: "ok", text: describe(result) });
    } catch (err) {
      setMessage({ tone: "error", text: err.message || "Something went wrong" });
    }
  };

  const onSimulate = (e) => {
    e.preventDefault();
    const store = areas.find((a) => a._id === areaId)?.name || "store";
    run(
      () =>
        simulateSurge({
          areaId,
          category,
          orders: Number(orders),
          durationMinutes: Number(minutes),
          includeBaseline: withBaseline,
        }),
      (r) =>
        `${r.ordersCreated} orders (${r.totalUnits} units) placed at ${store}` +
        (r.baselineOrdersCreated ? ` plus ${r.baselineOrdersCreated} history orders` : "") +
        ` · ${r.alertsCreated} surge alert${r.alertsCreated === 1 ? "" : "s"} raised`
    );
  };

  const onDetect = () =>
    run(runDetection, (alerts) => {
      const n = Array.isArray(alerts) ? alerts.length : 0;
      return n ? `Sweep complete · ${n} surge alert${n === 1 ? "" : "s"} raised` : "Sweep complete · no new surges";
    });

  const onTrain = () =>
    run(retrainModel, (s) => `Model retrained on ${s?.sampleCount ?? 0} samples`);

  const noStores = areas.length === 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Simulate + detect */}
      <form onSubmit={onSimulate} className="card card-p lg:col-span-2 space-y-4">
        <div className="card-hd !mb-0">
          <h3 className="section-title flex items-center gap-2">
            <Zap className="w-4 h-4 text-accent" /> Simulate demand
          </h3>
          <button
            type="button"
            onClick={onDetect}
            disabled={!!busy || noStores}
            className="btn btn-ghost btn-sm"
            title="Compare current demand with baseline for every store and raise alerts"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === "detect" ? "animate-spin" : ""}`} />
            {busy === "detect" ? "Detecting…" : "Run detection"}
          </button>
        </div>

        <p className="text-[13px] text-slate-500 -mt-1">
          Place a burst of orders at one store. The detector then compares the new demand with that store's
          normal level and raises an alert if it spikes.
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field label="Store">
            <select className="input" value={areaId} onChange={(e) => setAreaId(e.target.value)} disabled={noStores}>
              {areas.map((a) => (
                <option key={a._id} value={a._id}>{a.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>{capitalize(c)}</option>
              ))}
            </select>
          </Field>
          <Field label="Orders">
            <input className="input num" type="number" min={1} max={500} value={orders} onChange={(e) => setOrders(e.target.value)} />
          </Field>
          <Field label="Over (minutes)">
            <input className="input num" type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[13px] text-slate-600 cursor-pointer">
            <input type="checkbox" checked={withBaseline} onChange={(e) => setWithBaseline(e.target.checked)} className="accent-[var(--color-accent)]" />
            If the store has no orders in the past 5 days, create normal history first (detection needs it)
          </label>
          <button type="submit" disabled={!!busy || noStores || !category} className="btn btn-primary">
            <Play className="w-3.5 h-3.5 fill-current" />
            {busy === "simulate" ? "Simulating…" : "Simulate surge"}
          </button>
        </div>

        {message && (
          <p
            role="status"
            className={`text-[13px] rounded-lg px-3 py-2 ${
              message.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
            }`}
          >
            {message.text}
          </p>
        )}
      </form>

      {/* ML model */}
      <div className="card card-p space-y-4">
        <div className="card-hd !mb-0">
          <h3 className="section-title flex items-center gap-2">
            <Brain className="w-4 h-4 text-accent" /> Demand forecast model
          </h3>
          {mlStatus?.trained ? (
            <span className="badge badge-ok">Trained</span>
          ) : (
            <span className="badge badge-neutral">Not trained</span>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 text-[13px]">
          <div>
            <dt className="label-faint">Training samples</dt>
            <dd className="num font-semibold text-slate-900">{mlStatus?.sampleCount ?? "—"}</dd>
          </div>
          <div>
            <dt className="label-faint">Last trained</dt>
            <dd className="font-semibold text-slate-900">{timeAgo(mlStatus?.lastTrainedAt)}</dd>
          </div>
        </dl>

        {mlStatus?.trained && mlStatus.topFeatures?.length > 0 ? (
          <div>
            <span className="label-faint block mb-1.5">What drives the forecast</span>
            <ul className="space-y-1.5">
              {mlStatus.topFeatures.slice(0, 4).map((f) => (
                <li key={f.name} className="flex items-center gap-2 text-[12px]">
                  <span className="w-32 shrink-0 text-slate-600 truncate">{featureLabel(f.name)}</span>
                  <span className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <span className="block h-full bg-accent rounded-full" style={{ width: `${Math.round(f.importance * 100)}%` }} />
                  </span>
                  <span className="num w-9 text-right text-slate-500">{Math.round(f.importance * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-[12px] text-slate-500">
            The model learns from the last 5 days of orders. Simulate some demand, then retrain.
          </p>
        )}

        <button type="button" onClick={onTrain} disabled={!!busy} className="btn btn-ghost btn-sm w-full justify-center">
          <RefreshCw className={`w-3.5 h-3.5 ${busy === "train" ? "animate-spin" : ""}`} />
          {busy === "train" ? "Training…" : "Retrain model"}
        </button>
      </div>
    </div>
  );
};

const Field = ({ label, children }) => (
  <label className="block">
    <span className="label-faint block mb-1">{label}</span>
    {children}
  </label>
);

export default ControlPanel;
