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
    if (surgePct >= bandThresholds.critical) return "bg-rose-50 text-rose-700";
    if (surgePct >= bandThresholds.high) return "bg-amber-50 text-amber-700";
    if (surgePct >= bandThresholds.warning) return "bg-yellow-50 text-yellow-800";
    if (surgePct >= bandThresholds.watch) return "bg-sky-50 text-sky-700";
    return "bg-slate-50 text-slate-500";
  };

  const getCellLabel = (surgePct) => {
    if (surgePct >= bandThresholds.critical) return "Critical";
    if (surgePct >= bandThresholds.high) return "High";
    if (surgePct >= bandThresholds.warning) return "Warning";
    if (surgePct >= bandThresholds.watch) return "Watch";
    return "Normal";
  };

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div>
        <h2 className="page-title">Demand Analytics</h2>
        <p className="page-sub">
          Comparative supply-demand metrics, temporal velocity spikes, and categorical heat mapping.
        </p>
      </div>

      {/* Analytics Controls */}
      <div className="card p-4 flex flex-wrap gap-2 items-center">
        <TrendingUp className="w-4 h-4 text-slate-500 mr-1" />
        
        {/* Area selection */}
        <select
          value={selectedAreaId}
          onChange={(e) => setSelectedAreaId(e.target.value)}
          className="input w-auto py-2 text-[13px] cursor-pointer"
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
          className="input w-auto py-2 text-[13px] cursor-pointer capitalize"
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
          className="input w-auto py-2 text-[13px] cursor-pointer"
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
        <DemandChart
          type="bar"
          data={barChartData}
          title={
            selectedAreaId
              ? `Baseline vs current — ${areas.find((a) => a._id === selectedAreaId)?.name}`
              : "Baseline vs current demand"
          }
        />

        {/* Velocity curve */}
        <DemandChart
          type="line"
          data={velocityChartData}
          title="Historical velocity trend"
          action={
            selectedAreaId ? <span className="num text-[12px] text-slate-500">{timeWindow}</span> : null
          }
        />
      </div>

      {/* Category Heat Table (Area x Category -> surge %) */}
      <div className="space-y-3">
        <div className="card overflow-hidden">
          <div className="px-5 md:px-6 pt-5 md:pt-6 pb-4">
            <h4 className="section-title flex items-center gap-2">
              <Grid3X3 className="w-4 h-4 text-slate-500" />
              Surge by area and category
            </h4>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-white border-b border-hairline">
                <th className="label h-11 px-6 font-medium">Fulfillment center</th>
                {categories.map((cat) => (
                  <th key={cat} className="label h-11 px-4 text-center font-medium">
                    {cat}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {areas.map((area) => (
                <tr key={area._id} className="hover:bg-slate-50/20 transition-all">
                  <td className="p-4 px-6">
                    <div className="text-[13px] font-semibold text-slate-900">{area.name}</div>
                    <span className="text-[12px] text-slate-500">
                      <span className="num">
                        {(area.capacity.currentUnits / 1000).toFixed(1)}k/{(area.capacity.maxUnits / 1000).toFixed(0)}k
                      </span>{" "}
                      units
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
                      <td key={cat} className="p-2.5">
                        <div className={`rounded-lg p-3 text-center ${cellStyle}`}>
                          <div className="num text-[15px] font-semibold">{surgePct}%</div>
                          <div className="text-[11px] mt-0.5">{label}</div>
                          <div className="num text-[11px] text-slate-500 mt-0.5">
                            {match ? match.currentDemand : 0} / {match ? match.baselineDemand : 0}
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
        </div>

        {/* Heat Map Legend */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[12px] text-slate-500">
          <span className="label">Legend</span>
          {[
            ["bg-slate-200", "Normal", "<20%"],
            ["bg-sky-200", "Watch", "20–39%"],
            ["bg-yellow-200", "Warning", "40–59%"],
            ["bg-amber-200", "High", "60–99%"],
            ["bg-rose-200", "Critical", "≥100%"],
          ].map(([dot, name, range]) => (
            <span key={name} className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
              {name} <span className="num text-slate-500">{range}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
export default AnalyticsView;
