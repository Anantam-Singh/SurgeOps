import React from "react";
import { usePlatform } from "../../context/PlatformContext";
import { KpiCard } from "../../components/KpiCard";
import { SurgeBadge } from "../../components/SurgeBadge";
import { DemandChart } from "../../components/DemandChart";
import { AlertTriangle, ShieldCheck, HelpCircle, Zap, ShoppingBag } from "lucide-react";
import { KpiCardSkeleton, AlertsSkeleton, TopAreasSkeleton, ChartSkeleton } from "../../components/Skeleton";

export const DashboardView = ({ setActiveTab }) => {
  const {
    areas,
    orders,
    areaDemands,
    surgeAlerts,
    recommendations,
    resetSimulationData,
    isLoading
  } = usePlatform();

  // --- Compute Metrics ---
  const activeAlertsCount = surgeAlerts.length;
  
  // Unique areas at risk
  const riskAreasCount = new Set(
    surgeAlerts
      .filter(a => a.severity === "critical" || a.severity === "high")
      .map(a => a.areaId)
  ).size;

  const pendingRecsCount = recommendations.filter(r => r.status === "suggested").length;

  // Real hourly order counts computed from the live order feed (context holds
  // the last ~2 days) — powers the Orders/Hr KPI, its trend, and its sparkline.
  const HOUR_MS = 60 * 60 * 1000;
  const now = Date.now();
  const ordersInHourWindow = (hoursAgoEnd) => {
    const end = now - hoursAgoEnd * HOUR_MS;
    const start = end - HOUR_MS;
    return orders.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= start && t < end;
    }).length;
  };

  const ordersPerHour = ordersInHourWindow(0);
  const prevHourOrders = ordersInHourWindow(1);
  const hourDeltaPct = prevHourOrders > 0 ? Math.round(((ordersPerHour - prevHourOrders) / prevHourOrders) * 100) : null;
  const ordersTrend =
    hourDeltaPct === null
      ? { text: "no prior-hour data", type: "neutral" }
      : {
          text: `${hourDeltaPct >= 0 ? "+" : ""}${hourDeltaPct}% vs prev hour`,
          type: hourDeltaPct > 0 ? "increase" : hourDeltaPct < 0 ? "decrease" : "neutral",
        };

  const buildOrdersHistory = (hours) =>
    Array.from({ length: hours }, (_, idx) => {
      const hoursAgo = hours - 1 - idx;
      return { val: ordersInHourWindow(hoursAgo), time: hoursAgo === 0 ? "Now" : `${hoursAgo}h ago` };
    });
  const ordersHistory = { "12H": buildOrdersHistory(12), "24H": buildOrdersHistory(24) };

  // Sorted list of top areas by highest average surge
  const topAreas = [...areas]
    .map(area => {
      const areaD = areaDemands.filter(d => d.areaId === area._id);
      const avgSurge = areaD.length
        ? Math.round(areaD.reduce((sum, d) => sum + d.surgePercentage, 0) / areaD.length)
        : 0;
      return { ...area, avgSurge };
    })
    .sort((a, b) => b.avgSurge - a.avgSurge)
    .slice(0, 3); // top 3

  // Real system-wide demand time series: total units ordered per hour across
  // all areas for the last 7 hours, straight from the live order feed.
  const trendHours = 7;
  const demandHistory = Array.from({ length: trendHours }, (_, idx) => {
    const hoursAgo = trendHours - 1 - idx;
    const end = now - hoursAgo * HOUR_MS;
    const start = end - HOUR_MS;
    return orders
      .filter((o) => {
        const t = new Date(o.createdAt).getTime();
        return t >= start && t < end;
      })
      .reduce((sum, o) => sum + o.items.reduce((s, item) => s + (item.qty || 0), 0), 0);
  });
  const trendLabels = Array.from({ length: trendHours }, (_, idx) => {
    const hoursAgo = trendHours - 1 - idx;
    return hoursAgo === 0 ? "Now" : `-${hoursAgo}h`;
  });
  const systemTrendData = orders.length
    ? [
        {
          label: "System demand (units/hr)",
          baseline: Math.round(demandHistory.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, trendHours - 1)),
          current: demandHistory[demandHistory.length - 1],
          history: demandHistory,
          labels: trendLabels,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
            <Zap className="w-5 h-5 text-brand-blue fill-brand-cyan/20 animate-pulse" />
            Operations Control Dashboard
          </h2>
          <p className="text-xs text-slate-500 font-sans mt-0.5">
            Real-time supply-demand anomaly monitor and predictive inventory routing.
          </p>
        </div>
        <button
          onClick={resetSimulationData}
          className="text-xs font-black text-brand-blue bg-white border border-brand-coral hover:bg-brand-coral/5 px-4 py-2 rounded-full transition-all cursor-pointer shadow-xs"
        >
          Refresh Data
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Orders / Hr"
              value={ordersPerHour.toLocaleString()}
              trend={ordersTrend}
              history={ordersHistory}
              icon={<ShoppingBag className="w-5 h-5 text-brand-blue" />}
              onClick={() => setActiveTab?.("orders")}
            />
            <KpiCard
              label="Active Surges"
              value={activeAlertsCount}
              trend={{ text: `${activeAlertsCount > 2 ? "High Alert" : "Steady"}`, type: activeAlertsCount > 2 ? "decrease" : "neutral" }}
              icon={<AlertTriangle className="w-5 h-5 text-amber-500" />}
              onClick={() => setActiveTab?.("surges")}
            />
            <KpiCard
              label="Areas at Risk"
              value={riskAreasCount}
              trend={{ text: riskAreasCount > 0 ? `${riskAreasCount} critical hotspot${riskAreasCount > 1 ? "s" : ""}` : "all clear", type: riskAreasCount > 0 ? "decrease" : "neutral" }}
              icon={<ShieldCheck className="w-5 h-5 text-emerald-500" />}
              onClick={() => setActiveTab?.("analytics")}
            />
            <KpiCard
              label="Pending Recommendations"
              value={pendingRecsCount}
              trend={{ text: pendingRecsCount > 0 ? "action suggested" : "none pending", type: pendingRecsCount > 0 ? "increase" : "neutral" }}
              icon={<HelpCircle className="w-5 h-5 text-brand-coral" />}
              onClick={() => setActiveTab?.("recommendations")}
            />
          </>
        )}
      </div>

      {/* Primary Grid: Active Alerts & Top Areas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active Surge Alerts */}
        <div className="bg-white border border-slate-200/60 rounded-3xl p-6 md:p-8 shadow-xs lg:col-span-2 relative overflow-hidden">
          <div className="flex items-center justify-between mb-5 border-b border-slate-100 pb-4">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest font-sans flex items-center gap-2">
              <span className="w-1.5 h-3.5 bg-brand-blue rounded-xs"></span>
              Active Demand Surges
            </h3>
            <span className="text-[10px] font-black font-mono text-brand-blue bg-white px-2.5 py-1 rounded-full border border-brand-coral tracking-wider">
              {surgeAlerts.length} Active Hotspots
            </span>
          </div>

          {isLoading ? (
            <AlertsSkeleton />
          ) : (
            <div className="space-y-3">
              {surgeAlerts.length > 0 ? (
                surgeAlerts.map((alert) => {
                  const area = areas.find(a => a._id === alert.areaId);
                  const isCritical = alert.severity === "critical" || alert.severity === "high";
                  return (
                    <div
                      key={alert._id}
                      className="flex items-center justify-between p-4 bg-slate-50/40 hover:bg-white hover:shadow-md hover:border-slate-200/80 rounded-2xl border border-slate-100/80 transition-all duration-300 group"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="relative flex items-center justify-center">
                          <span className={`absolute inline-flex h-2 w-2 rounded-full ${isCritical ? "bg-rose-500 animate-ping" : "bg-brand-cyan animate-ping"} opacity-75`} />
                          <span className={`relative inline-flex rounded-full h-2 w-2 ${isCritical ? "bg-rose-600" : "bg-brand-blue"}`} />
                        </div>
                        <div>
                          <span className="text-sm font-bold text-slate-800 font-display group-hover:text-brand-blue transition-colors">
                            {area?.name || alert.areaId}
                          </span>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400 font-medium">
                            <span>Category: <strong className="text-slate-600 font-semibold uppercase font-mono tracking-wide">{alert.category}</strong></span>
                            <span>•</span>
                            <span>Surge: <strong className="text-brand-blue font-bold font-mono">{alert.surgePercentage}%</strong></span>
                          </div>
                        </div>
                      </div>
                      <SurgeBadge severity={alert.severity} size="sm" />
                    </div>
                  );
                })
              ) : (
                <div className="p-12 text-center text-slate-400 text-xs font-semibold font-mono border-2 border-dashed border-slate-100 rounded-2xl">
                  No active demand surges detected. System is steady.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top Areas List */}
        <div className="bg-white border border-slate-200/60 rounded-3xl p-6 md:p-8 shadow-xs">
          <div className="flex items-center justify-between mb-5 border-b border-slate-100 pb-4">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest font-sans flex items-center gap-2">
              <span className="w-1.5 h-3.5 bg-brand-blue rounded-xs"></span>
              Top Surging Areas
            </h3>
            <span className="text-[9px] font-bold font-mono text-slate-400 uppercase tracking-widest">
              Live Ranking
            </span>
          </div>

          {isLoading ? (
            <TopAreasSkeleton />
          ) : (
            <div className="space-y-4">
              {topAreas.map((area, index) => (
                <div key={area._id} className="flex items-center justify-between p-2.5 hover:bg-slate-50/50 rounded-2xl transition-colors duration-200">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 flex items-center justify-center rounded-xl bg-slate-50 text-slate-800 font-black text-xs font-mono border border-slate-200/50 shadow-2xs">
                      0{index + 1}
                    </span>
                    <div>
                      <span className="text-xs font-black text-slate-800 block tracking-tight font-display">
                        {area.name}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 mt-0.5 block font-bold">
                        {area.city} · {(area.config?.surgeSensitivity || "medium").toUpperCase()} SENSITIVITY
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-black text-brand-blue font-mono block">
                      {area.avgSurge}%
                    </span>
                    <span className="text-[8px] text-slate-400 font-mono uppercase font-bold block tracking-wider mt-0.5">
                      Avg Surge
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* System Demand Trend Chart */}
      {isLoading ? (
        <ChartSkeleton />
      ) : (
        <div className="bg-white border border-slate-200 rounded-[2rem] overflow-hidden shadow-sm">
          <DemandChart
            type="line"
            data={systemTrendData}
            title="System Demand Velocity Curve (Recent Temporal Trend)"
          />
        </div>
      )}
    </div>
  );
};

export default DashboardView;
