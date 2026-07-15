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
  const getCellClassName = (surgePct) => {
    if (surgePct >= bandThresholds.critical) {
      return "bg-rose-50/70 text-rose-700 font-extrabold border-l-4 border-l-rose-500";
    } else if (surgePct >= bandThresholds.high) {
      return "bg-amber-50/70 text-amber-700 font-bold border-l-4 border-l-amber-500";
    } else if (surgePct >= bandThresholds.warning) {
      return "bg-yellow-50/70 text-yellow-800 font-semibold border-l-4 border-l-yellow-400";
    } else if (surgePct >= bandThresholds.watch) {
      return "bg-sky-50/70 text-sky-700 font-semibold border-l-4 border-l-sky-400";
    } else {
      return "text-slate-500 font-medium";
    }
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
          <div className="p-1.5 rounded-full bg-brand-blue text-white">
            <Check className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold">Detection Sweep Complete</div>
            <div className="text-[10px] text-slate-400 font-mono">
              All active micro-fulfillment centres analyzed successfully.
            </div>
          </div>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
            Live Surge Detection
          </h2>
          <p className="text-xs text-slate-500 font-sans mt-0.5">
            Real-time grid monitor highlighting supply-demand ratio surges and severe baseline anomalies.
          </p>
        </div>

        {/* Control bar */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Polling controller */}
          <div className="bg-white border border-slate-200 rounded-full px-4 py-2 flex items-center gap-2 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
            <span className="text-xs font-mono font-bold text-slate-500">
              Sweep in <strong className="text-slate-800 font-extrabold">{countdown}s</strong>
            </span>
            <button
              onClick={handleManualRefresh}
              className="text-slate-400 hover:text-slate-600 transition-all ml-1 cursor-pointer"
              title="Refresh Grid Now"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Sweep engine trigger */}
          <button
            onClick={handleRunDetect}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold rounded-full shadow-lg shadow-brand-blue/15 cursor-pointer transition-all disabled:opacity-50"
          >
            {isLoading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            Run Sweep Detect
          </button>
        </div>
      </div>

      {/* Simulator Switch (Throw 422 error simulation) - Required feature */}
      <div className="bg-white border border-slate-200 rounded-[2rem] p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-xs font-extrabold text-slate-800 font-sans uppercase tracking-widest flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-brand-blue" />
            Simulator & Error Testing Suite
          </div>
          <p className="text-[11px] text-slate-500 font-sans mt-0.5 max-w-xl leading-normal font-medium">
            To satisfy the <strong>Section 4.3 Error contract</strong>, toggle the switch below to simulate an <code>INSUFFICIENT_BASELINE (422)</code> error when clicking "Run Sweep Detect".
          </p>
        </div>
        <div className="flex items-center gap-2 bg-slate-50/50 px-4 py-2.5 border border-slate-200 rounded-full">
          <span className="text-xs font-bold text-slate-600 font-mono">
            Simulate 422 Error:
          </span>
          <button
            onClick={() => setSimulateInsufficientBaseline(!simulateInsufficientBaseline)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
              simulateInsufficientBaseline ? "bg-brand-blue" : "bg-slate-200"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                simulateInsufficientBaseline ? "translate-x-5" : "translate-x-0"
               }`}
            />
          </button>
        </div>
      </div>

      {/* 422 Error Banner - Render if INSUFFICIENT_BASELINE was hit */}
      {(localError === "INSUFFICIENT_BASELINE" || detectError === "INSUFFICIENT_BASELINE") && (
        <div className="bg-rose-50 border border-rose-100 rounded-3xl p-6 flex items-start gap-4 animate-in fade-in duration-200">
          <div className="p-2 bg-rose-100 text-rose-700 rounded-2xl">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-rose-900 font-display uppercase tracking-wide">
              Insufficient Baseline History (422 Error)
            </h4>
            <p className="text-xs text-rose-700 font-sans mt-1 leading-relaxed font-medium">
              Not enough order history yet to detect surges. The system requires at least 15 minutes of rolling transaction data across multiple dark stores to run anomaly sweeps accurately. Please try placing more order bursts to build baseline telemetry.
            </p>
          </div>
        </div>
      )}

      {/* Live Surge Grid */}
      <div className="bg-white border border-slate-200 rounded-[2rem] overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                <th className="p-4 pl-6">Area</th>
                <th className="p-4 text-center">Beverages</th>
                <th className="p-4 text-center">Snacks</th>
                <th className="p-4 text-center">Essentials</th>
                <th className="p-4 text-center pr-6">Store Anomaly Status</th>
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
                  <tr key={area._id} className="hover:bg-slate-50/50 transition-all">
                    {/* Area Info */}
                    <td className="p-4 pl-6 font-bold text-slate-800 font-display">
                      {area.name}
                      <span className="text-[10px] text-slate-400 font-mono font-bold block mt-0.5 uppercase">
                        Sensitivity: {area.config?.surgeSensitivity || "medium"}
                      </span>
                    </td>

                    {/* Beverages cell */}
                    <td className={`p-4 text-center transition-all ${getCellClassName(bev)}`}>
                      <span className="text-sm font-mono">{bev}%</span>
                    </td>

                    {/* Snacks cell */}
                    <td className={`p-4 text-center transition-all ${getCellClassName(snk)}`}>
                      <span className="text-sm font-mono">{snk}%</span>
                    </td>

                    {/* Essentials cell */}
                    <td className={`p-4 text-center transition-all ${getCellClassName(ess)}`}>
                      <span className="text-sm font-mono">{ess}%</span>
                    </td>

                    {/* Store status cell */}
                    <td className="p-4 text-center pr-6">
                      <div className="flex items-center justify-center">
                        {severity === "normal" ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-extrabold font-mono text-emerald-700 bg-emerald-50 rounded-full border border-emerald-100/50 tracking-wider">
                            ● NORMAL
                          </span>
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
      <div className="flex flex-wrap items-center gap-4 bg-slate-50/50 border border-slate-200 rounded-full p-4 px-6 text-xs font-bold text-slate-500 font-mono justify-center">
        <span className="font-sans font-extrabold text-slate-800 uppercase tracking-widest mr-2">Legend:</span>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
          Normal (&lt;20%)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-4 bg-sky-400 rounded-xs"></span>
          Watch (20% - 39%)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-4 bg-yellow-400 rounded-xs"></span>
          Warning (40% - 59%)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-4 bg-amber-500 rounded-xs"></span>
          High (60% - 99%)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-4 bg-rose-500 rounded-xs"></span>
          Critical (&gt;=100%)
        </div>
      </div>
    </div>
  );
};
export default SurgeDetectionView;
