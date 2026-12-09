import React, { useState, useEffect } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { SurgeBadge } from "../../components/SurgeBadge";
import { RefreshCw, Play, AlertTriangle, Check, HelpCircle } from "lucide-react";

export const SurgeDetectionView = () => {
  const {
    areas,
    areaDemands,
    surgeAlerts,
    runManualDetection,
    isLoading,
    detectError,
    simulateInsufficientBaseline,
    setSimulateInsufficientBaseline,
    bandThresholds
  } = usePlatform();

  // Polling countdown state (30s)
  const [countdown, setCountdown] = useState(30);
  const [showSweepSuccess, setShowSweepSuccess] = useState(false);
  const [localError, setLocalError] = useState(null);

  // Auto-refresh countdown emulation
  useEffect(() => {
    const id = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          // Trigger silent auto refresh / recompute
          return 30;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(id);
  }, []);

  const handleManualRefresh = () => {
    setCountdown(30);
  };

  const handleRunDetect = async () => {
    setLocalError(null);
    setShowSweepSuccess(false);
    try {
      await runManualDetection();
      setShowSweepSuccess(true);
      setCountdown(30);
      setTimeout(() => setShowSweepSuccess(false), 3000);
    } catch (err) {
      setLocalError(err.message || "Error running model.");
    }
  };

  // Helper to get cells text & styles
  // Intensity is carried by text colour/weight plus a soft tint — not by a heavy
  // left rule, which fought with the right-aligned numerals.
  const getCellClassName = (surgePct) => {
    if (surgePct >= bandThresholds.critical) return "bg-rose-50/60 text-rose-700 font-semibold";
    if (surgePct >= bandThresholds.high) return "bg-amber-50/60 text-amber-700 font-semibold";
    if (surgePct >= bandThresholds.warning) return "bg-yellow-50/60 text-yellow-800 font-medium";
    if (surgePct >= bandThresholds.watch) return "bg-sky-50/60 text-sky-700 font-medium";
    return "text-slate-500";
  };

  // Check overall status of an area
  const getAreaSeverity = (areaId) => {
    const alerts = surgeAlerts.filter((a) => a.areaId === areaId);
    if (alerts.some((a) => a.severity === "critical")) return "critical";
    if (alerts.some((a) => a.severity === "high")) return "high";
    if (alerts.some((a) => a.severity === "warning")) return "warning";
    if (alerts.some((a) => a.severity === "watch")) return "watch";
    return "normal";
  };

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {showSweepSuccess && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 border border-slate-800 text-white rounded-3xl px-6 py-4 shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4">
          <div className="p-1.5 rounded-full bg-accent text-white">
            <Check className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold">Detection Sweep Complete</div>
            <div className="text-[10px] text-slate-500 font-mono">
              All active micro-fulfillment centres analyzed successfully.
            </div>
          </div>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="page-title">Live Surge Detection</h2>
          <p className="page-sub">
            Real-time grid monitor highlighting supply-demand ratio surges and severe baseline anomalies.
          </p>
        </div>

        {/* Control bar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="num text-[12px] text-slate-500 px-1">Sweep in {countdown}s</span>
          <button onClick={handleManualRefresh} className="icon-btn" title="Refresh grid now" aria-label="Refresh grid now">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button onClick={handleRunDetect} disabled={isLoading} className="btn btn-primary">
            {isLoading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            Run sweep
          </button>
        </div>
      </div>

      {/* Dev-only 422 simulator. Kept for the §4.3 error contract, but given
          secondary visual weight — debug scaffolding should never outrank the
          live operational data on the same screen (see DESIGN.md). */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-100/60 border border-slate-200/70">
        <div className="flex items-start gap-2 text-slate-500 min-w-0">
          <HelpCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <p className="text-[12px] leading-snug">
            Developer tool — simulate an <code className="num text-[11px]">INSUFFICIENT_BASELINE (422)</code>{" "}
            response on the next sweep.
          </p>
        </div>
        <label className="flex items-center gap-2 cursor-pointer shrink-0">
          <span className="text-[12px] font-medium text-slate-600">Simulate 422</span>
          <button
            type="button"
            role="switch"
            aria-checked={simulateInsufficientBaseline}
            onClick={() => setSimulateInsufficientBaseline(!simulateInsufficientBaseline)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 ${
                simulateInsufficientBaseline ? "bg-accent" : "bg-slate-300"
              }`}
          >
            <span
              className={`pointer-events-none absolute top-0.5 left-0.5 inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                simulateInsufficientBaseline ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </label>
      </div>

      {/* 422 Error Banner - Render if INSUFFICIENT_BASELINE was hit */}
      {(localError === "INSUFFICIENT_BASELINE" || detectError === "INSUFFICIENT_BASELINE") && (
        <div className="bg-rose-50 border border-rose-100 rounded-3xl p-6 flex items-start gap-4 animate-in fade-in duration-200">
          <div className="p-2 bg-rose-100 text-rose-700 rounded-2xl">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-rose-900 uppercase tracking-wide">
              Insufficient Baseline History (422 Error)
            </h4>
            <p className="text-xs text-rose-700 font-sans mt-1 leading-relaxed font-medium">
              Not enough order history yet to detect surges. The system requires at least 15 minutes of rolling transaction data across multiple dark stores to run anomaly sweeps accurately. Please try placing more order bursts to build baseline telemetry.
            </p>
          </div>
        </div>
      )}

      {/* Quiet-state hint: surge detection compares current demand against
          several days of baseline history, so a brand-new outlet (or one with no
          recent orders) stays silent until that history accumulates — which can
          otherwise read as "nothing is working". */}
      {areas.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-[2rem] p-8 text-center text-slate-500 font-sans text-xs font-medium">
          No outlets yet — add a fulfillment center on the <strong>Outlets</strong> page to start monitoring surges.
        </div>
      ) : areaDemands.length === 0 ? (
        <div className="bg-sky-50/60 border border-sky-100 rounded-[2rem] p-6 flex items-start gap-4">
          <div className="p-2 bg-sky-100 text-sky-700 rounded-2xl">
            <HelpCircle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-sky-900">Building baseline history</h4>
            <p className="text-xs text-sky-700 font-sans mt-1 leading-relaxed font-medium">
              Surge detection compares current demand against several days of history, so new outlets stay quiet
              until they've accumulated it. Keep ingesting orders — once a few days of activity build up, anomalies
              start showing here automatically.
            </p>
          </div>
        </div>
      ) : null}

      {/* Live Surge Grid */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white border-b border-hairline">
                <th className="label sticky top-0 z-10 bg-white h-11 px-4 pl-6 font-medium">Area</th>
                <th className="label sticky top-0 z-10 bg-white h-11 px-4 text-right font-medium">Beverages</th>
                <th className="label sticky top-0 z-10 bg-white h-11 px-4 text-right font-medium">Snacks</th>
                <th className="label sticky top-0 z-10 bg-white h-11 px-4 text-right font-medium">Essentials</th>
                <th className="label sticky top-0 z-10 bg-white h-11 px-4 text-right pr-6 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {areas.map((area) => {
                // Find category percentages for this area
                const bev = areaDemands.find((d) => d.areaId === area._id && d.category === "beverages")?.surgePercentage ?? 0;
                const snk = areaDemands.find((d) => d.areaId === area._id && d.category === "snacks")?.surgePercentage ?? 0;
                const ess = areaDemands.find((d) => d.areaId === area._id && d.category === "essentials")?.surgePercentage ?? 0;
                const severity = getAreaSeverity(area._id);

                return (
                  <tr key={area._id} className="hover:bg-slate-50/60 transition-colors">
                    {/* Area Info */}
                    <td className="px-4 pl-6 py-2.5">
                      <span className="text-[13px] font-medium text-slate-900 block leading-tight">{area.name}</span>
                      <span className="text-[12px] text-slate-500 block leading-tight">
                        {area.config?.surgeSensitivity || "medium"} sensitivity
                      </span>
                    </td>

                    <td className={`px-4 py-2.5 text-right num ${getCellClassName(bev)}`}>{bev}%</td>
                    <td className={`px-4 py-2.5 text-right num ${getCellClassName(snk)}`}>{snk}%</td>
                    <td className={`px-4 py-2.5 text-right num ${getCellClassName(ess)}`}>{ess}%</td>

                    {/* Store status cell */}
                    <td className="px-4 pr-6 py-2.5">
                      <div className="flex items-center justify-end">
                        {severity === "normal" ? (
                          <span className="badge badge-ok">Normal</span>
                        ) : (
                          <SurgeBadge severity={severity} size="sm" />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Grid Status Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[12px] text-slate-500">
        <span className="label">Legend</span>
        {[
          ["bg-emerald-500", "Normal", "<20%"],
          ["bg-sky-400", "Watch", "20–39%"],
          ["bg-yellow-400", "Warning", "40–59%"],
          ["bg-amber-500", "High", "60–99%"],
          ["bg-rose-500", "Critical", "≥100%"],
        ].map(([dot, name, range]) => (
          <span key={name} className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
            {name} <span className="num text-slate-500">{range}</span>
          </span>
        ))}
      </div>
    </div>
  );
};
export default SurgeDetectionView;
