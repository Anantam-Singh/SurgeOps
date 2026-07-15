import React, { useState, useEffect } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { DemandChart } from "../../components/DemandChart";
import { getVelocityCurve } from "../../api/analytics.api";
import { TrendingUp, BarChart3, Grid3X3 } from "lucide-react";

export const AnalyticsView = () => {
  const {
    products,
    areas,
    areaDemands,
    bandThresholds
  } = usePlatform();

  // Filter states
  const [selectedAreaId, setSelectedAreaId] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [timeWindow, setTimeWindow] = useState("60m");

  const categories = Array.from(new Set(products.map((p) => p.category)));

  // Filter demands for chart representation
  const chartDemands = areaDemands.filter((demand) => {
    if (selectedAreaId && demand.areaId !== selectedAreaId) return false;
    if (selectedCategory && demand.category !== selectedCategory) return false;
    return true;
  });

  // Convert demands to the standard chart format. DemandChart scales its own
  // width and scrolls horizontally, so every area/category shows — nothing
  // gets silently dropped as more outlets are added.
  const barChartData = chartDemands.map((d) => {
    const area = areas.find((a) => a._id === d.areaId);
    const labelStr = `${area?.name || d.areaId} (${d.category.substring(0, 3)})`;
    return {
      label: labelStr,
      baseline: d.baselineDemand,
      current: d.currentDemand
    };
  });

  // Real velocity time-series from the backend (engine/velocity.js window buckets),
  // fetched whenever an area is selected — the endpoint requires areaId.
  const [velocityCurve, setVelocityCurve] = useState(null);

  useEffect(() => {
    if (!selectedAreaId) {
      setVelocityCurve(null);
      return;
    }
    let cancelled = false;
    getVelocityCurve({ areaId: selectedAreaId, category: selectedCategory || undefined })
      .then((data) => {
        if (!cancelled) setVelocityCurve(data);
      })
      .catch(() => {
        if (!cancelled) setVelocityCurve(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAreaId, selectedCategory]);

  const velocityChartData = velocityCurve
    ? [
        {
          label: `Velocity (${velocityCurve.category})`,
          baseline: velocityCurve.baseline,
          current: velocityCurve.current,
          history: velocityCurve.history,
        },
      ]
    : [];

  // Helper to get surge cell styles based on severity bands
  const getCellStyles = (surgePct) => {
    if (surgePct >= bandThresholds.critical) {
      return "bg-rose-50 border-rose-100 text-rose-700 font-bold";
    } else if (surgePct >= bandThresholds.high) {
      return "bg-amber-50 border-amber-100 text-amber-700 font-bold";
    } else if (surgePct >= bandThresholds.warning) {
      return "bg-yellow-50 border-yellow-100 text-yellow-800 font-semibold";
    } else if (surgePct >= bandThresholds.watch) {
      return "bg-sky-50 border-sky-100 text-sky-700 font-semibold";
    } else {
      return "bg-emerald-50/50 border-slate-100 text-slate-500 font-medium";
    }
  };

  const getCellLabel = (surgePct) => {
    if (surgePct >= bandThresholds.critical) return "CRITICAL";
    if (surgePct >= bandThresholds.high) return "HIGH";
    if (surgePct >= bandThresholds.warning) return "WARNING";
    if (surgePct >= bandThresholds.watch) return "WATCH";
    return "NORMAL";
  };

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div>
        <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
          Demand Analytics
        </h2>
        <p className="text-xs text-slate-500 font-sans mt-0.5">
          Comparative supply-demand metrics, temporal velocity spikes, and categorical heat mapping.
        </p>
      </div>

      {/* Analytics Controls */}
      <div className="bg-white border border-slate-200 rounded-[2rem] p-6 shadow-sm flex flex-wrap gap-4 items-center">
        <div className="text-xs font-extrabold text-slate-800 uppercase tracking-widest font-sans mr-2 flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 text-brand-blue" />
          <span>Chart Dimensions:</span>
        </div>
        
        {/* Area selection */}
        <select
          value={selectedAreaId}
          onChange={(e) => setSelectedAreaId(e.target.value)}
          className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer"
        >
          <option value="">All Fulfillment Centers</option>
          {areas.map((a) => (
            <option key={a._id} value={a._id}>
              {a.name}
            </option>
          ))}
        </select>

        {/* Category Selection */}
        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer capitalize"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        {/* Window Selection */}
        <select
          value={timeWindow}
          onChange={(e) => setTimeWindow(e.target.value)}
          className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer"
        >
          <option value="30m">Recent 30 Minutes</option>
          <option value="60m">Recent 60 Minutes</option>
          <option value="120m">Recent 120 Minutes</option>
          <option value="24h">Past 24 Hours</option>
        </select>
      </div>

      {/* Comparative Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Baseline vs Current */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono px-1">
            <BarChart3 className="w-4 h-4 text-brand-blue" />
            Baseline vs Current Demand (Quantity Compare)
          </div>
          <DemandChart
            type="bar"
            data={barChartData}
            title={
              selectedAreaId
                ? `Demand Profile - ${areas.find((a) => a._id === selectedAreaId)?.name}`
                : "Aggregated Demand Profiles (Area × Category)"
            }
          />
        </div>

        {/* Velocity curve */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono px-1">
            <TrendingUp className="w-4 h-4 text-brand-blue" />
            Historical Velocity Trend (Time-Series)
          </div>
          <DemandChart
            type="line"
            data={velocityChartData}
            title={
              selectedAreaId
                ? `Temporal Velocity Curve - window: ${timeWindow}`
                : "Select a Fulfillment Center to view velocity trend"
            }
          />
        </div>
      </div>

      {/* Category Heat Table (Area x Category -> surge %) */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono px-1">
          <Grid3X3 className="w-4 h-4 text-brand-blue" />
          Category Surge Heat Table (Area × Category → Surge %)
        </div>

        <div className="bg-white border border-slate-200 rounded-[2rem] overflow-hidden shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                <th className="p-4 px-6">Fulfillment Center / Area</th>
                {categories.map((cat) => (
                  <th key={cat} className="p-4 text-center capitalize">
                    {cat}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {areas.map((area) => (
                <tr key={area._id} className="hover:bg-slate-50/20 transition-all">
                  <td className="p-4 px-6 font-bold text-slate-800">
                    <div>{area.name}</div>
                    <span className="text-[10px] font-mono text-slate-400 font-bold">
                      Store capacity: {(area.capacity.currentUnits / 1000).toFixed(1)}k/{(area.capacity.maxUnits / 1000).toFixed(0)}k units
                    </span>
                  </td>

                  {categories.map((cat) => {
                    const match = areaDemands.find(
                      (d) => d.areaId === area._id && d.category === cat
                    );
                    const surgePct = match ? match.surgePercentage : 0;
                    const cellStyle = getCellStyles(surgePct);
                    const label = getCellLabel(surgePct);

                    return (
                      <td key={cat} className="p-3">
                        <div
                          className={`rounded-2xl p-3.5 text-center border transition-all ${cellStyle}`}
                        >
                          <div className="text-base font-mono font-black">{surgePct}%</div>
                          <div className="text-[8px] font-extrabold font-sans tracking-widest uppercase mt-0.5">
                            {label}
                          </div>
                          <div className="text-[9px] text-slate-400 font-semibold mt-0.5 font-mono">
                            {match ? match.currentDemand : 0} / {match ? match.baselineDemand : 0} units
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Heat Map Legend */}
        <div className="flex flex-wrap items-center gap-4 bg-slate-50/50 border border-slate-200 rounded-full p-4 px-6 text-xs font-bold text-slate-500 font-mono justify-center">
          <span className="font-sans font-extrabold text-slate-800 uppercase tracking-widest mr-2">Legend:</span>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-emerald-100 border border-emerald-200"></span>
            Normal (&lt;20%)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-sky-100 border border-sky-200"></span>
            Watch (20% - 39%)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-yellow-100 border border-yellow-200"></span>
            Warning (40% - 59%)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-amber-100 border border-amber-200"></span>
            High (60% - 99%)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-rose-100 border border-rose-200"></span>
            Critical (&gt;=100%)
          </div>
        </div>
      </div>
    </div>
  );
};
export default AnalyticsView;
