import React from "react";
import { usePlatform } from "../../context/PlatformContext";
import { SurgeBadge } from "../../components/SurgeBadge";
import { capitalize, timeAgo } from "../../lib/format";

const SEVERITY_RANK = { critical: 3, high: 2, warning: 1 };

/** Open surge alerts, worst first. */
export const AlertList = () => {
  const { areas, surgeAlerts } = usePlatform();

  const sorted = [...surgeAlerts].sort(
    (a, b) =>
      (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0) ||
      new Date(b.detectedAt) - new Date(a.detectedAt)
  );

  return (
    <div className="card card-p">
      <div className="card-hd">
        <h3 className="section-title">Active surge alerts</h3>
        <span className={`badge ${sorted.length ? "badge-crit" : "badge-neutral"}`}>{sorted.length} open</span>
      </div>

      {sorted.length === 0 ? (
        <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl">
          <p className="text-[13px] font-semibold text-slate-700">No active surges</p>
          <p className="text-[12px] text-slate-500 mt-1">Demand is close to normal everywhere. Simulate a surge above to see one.</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto -mx-1">
          {sorted.map((alert) => (
            <li key={alert._id} className="flex items-center justify-between gap-3 py-3 px-1">
              <div className="min-w-0">
                <span className="text-[13px] font-semibold text-slate-900 block truncate">
                  {areas.find((a) => a._id === alert.areaId)?.name || alert.areaId} · {capitalize(alert.category)}
                </span>
                <span className="text-[12px] text-slate-500">
                  <span className="num font-medium text-slate-800">+{Math.round(alert.surgePercentage)}%</span>{" "}
                  ({alert.currentDemand} vs {alert.baselineDemand} units in {alert.windowMinutes} min) ·{" "}
                  {Number.isFinite(alert.metadata?.chance) && (
                    <span title="How sure the trained model is that this is a real surge and not an ordinary busy hour.">
                      {Math.round(alert.metadata.chance * 100)}% sure ·{" "}
                    </span>
                  )}
                  {Number.isFinite(alert.metadata?.zScore) && (
                    <span title="Standard deviations above the usual level. The higher it is, the less likely the jump is random variation.">
                      {alert.metadata.confirmedBy === "sustained" && Number.isFinite(alert.metadata.sustainedZScore)
                        ? `${alert.metadata.sustainedZScore.toFixed(1)}σ above normal over ${(alert.windowMinutes * 2) / 60} h`
                        : `${alert.metadata.zScore.toFixed(1)}σ above normal`}{" "}
                      ·{" "}
                    </span>
                  )}
                  {timeAgo(alert.detectedAt || alert.createdAt)}
                </span>
              </div>
              <SurgeBadge severity={alert.severity} size="sm" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AlertList;
