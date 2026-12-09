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
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="page-title flex items-center gap-2">
            <Zap className="w-5 h-5 text-accent" />
            Operations Control
          </h2>
          <p className="page-sub">
            Real-time supply-demand anomaly monitor and predictive inventory routing.
          </p>
        </div>
        <button onClick={resetSimulationData} className="btn btn-ghost btn-sm shrink-0">
          Refresh data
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
              label="Orders / hr"
              value={ordersPerHour.toLocaleString()}
              trend={ordersTrend}
              history={ordersHistory}
              icon={<ShoppingBag className="w-5 h-5" />}
              onClick={() => setActiveTab?.("orders")}
            />
            <KpiCard
              label="Active surges"
              value={activeAlertsCount}
              trend={{ text: `${activeAlertsCount > 2 ? "High alert" : "Steady"}`, type: activeAlertsCount > 2 ? "decrease" : "neutral" }}
              icon={<AlertTriangle className="w-5 h-5" />}
              onClick={() => setActiveTab?.("surges")}
            />
            <KpiCard
              label="Areas at risk"
              value={riskAreasCount}
              trend={{ text: riskAreasCount > 0 ? `${riskAreasCount} critical hotspot${riskAreasCount > 1 ? "s" : ""}` : "all clear", type: riskAreasCount > 0 ? "decrease" : "neutral" }}
              icon={<ShieldCheck className="w-5 h-5" />}
              onClick={() => setActiveTab?.("analytics")}
            />
            <KpiCard
              label="Pending recommendations"
              value={pendingRecsCount}
              trend={{ text: pendingRecsCount > 0 ? "action suggested" : "none pending", type: pendingRecsCount > 0 ? "increase" : "neutral" }}
              icon={<HelpCircle className="w-5 h-5" />}
              onClick={() => setActiveTab?.("recommendations")}
            />
          </>
        )}
      </div>

      {/* Primary Grid: Active Alerts & Top Areas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active Surge Alerts */}
        <div className="card card-p lg:col-span-2">
          <div className="card-hd">
            <h3 className="section-title">Active demand surges</h3>
            <span className={`badge ${surgeAlerts.length > 0 ? "badge-accent" : "badge-neutral"}`}>
              {surgeAlerts.length} active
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
                      className="flex items-center justify-between gap-3 py-3 px-3 -mx-1 rounded-lg hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`shrink-0 h-2 w-2 rounded-full ${isCritical ? "bg-rose-500" : "bg-accent"}`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <span className="text-[13px] font-semibold text-slate-900 truncate block">
                            {area?.name || alert.areaId}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[12px] text-slate-500">
                            <span className="capitalize">{alert.category}</span>
                            <span className="text-slate-300">·</span>
                            <span className="num text-slate-700 font-medium">+{alert.surgePercentage}%</span>
                          </div>
                        </div>
                      </div>
                      <SurgeBadge severity={alert.severity} size="sm" />
                    </div>
                  );
                })
              ) : (
                <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl">
                  <p className="text-[13px] font-semibold text-slate-700">No active surges</p>
                  <p className="text-[12px] text-slate-500 mt-1">
                    Demand is tracking close to baseline across every outlet.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top Areas List */}
        <div className="card card-p">
          <div className="card-hd">
            <h3 className="section-title">Top surging areas</h3>
            <span className="label-faint">Live</span>
          </div>

          {isLoading ? (
            <TopAreasSkeleton />
          ) : (
            <div className="divide-y divide-slate-100">
              {topAreas.map((area, index) => (
                <div key={area._id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="num w-6 h-6 shrink-0 flex items-center justify-center rounded-md bg-slate-100 text-slate-500 text-[11px] font-semibold">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <span className="text-[13px] font-semibold text-slate-900 block truncate">
                        {area.name}
                      </span>
                      <span className="text-[12px] text-slate-500 block truncate">
                        {area.city} · {area.config?.surgeSensitivity || "medium"} sensitivity
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="num text-[13px] font-semibold text-slate-900 block">
                      {area.avgSurge}%
                    </span>
                    <span className="text-[11px] text-slate-500 block">avg surge</span>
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
        <div className="card overflow-hidden">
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
