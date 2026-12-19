import React from "react";
import { usePlatform } from "../../context/PlatformContext";
import { SurgeBadge } from "../../components/SurgeBadge";
import { capitalize, surgeTone } from "../../lib/format";

const SEVERITY_RANK = { critical: 3, high: 2, warning: 1 };

/** Every store × category: how far current demand is above its baseline. */
export const SurgeGrid = ({ categories }) => {
  const { areas, areaDemands, surgeAlerts } = usePlatform();

  const demandFor = (areaId, category) =>
    areaDemands.find((d) => d.areaId === areaId && d.category === category);

  const worstSeverity = (areaId) =>
    surgeAlerts
      .filter((a) => a.areaId === areaId)
      .reduce((worst, a) => ((SEVERITY_RANK[a.severity] || 0) > (SEVERITY_RANK[worst] || 0) ? a.severity : worst), null);

  return (
    <div className="card overflow-hidden">
      <div className="card-p !pb-3">
        <h3 className="section-title">Demand vs. baseline by store</h3>
        <p className="text-[12px] text-slate-500 mt-0.5">
          Surge % = how much the last window's orders exceed the store's normal level. Below each: current / baseline units.
        </p>
      </div>

      {areas.length === 0 ? (
        <p className="px-6 pb-6 text-[13px] text-slate-500">
          No stores on this account yet. Run <code className="num text-[12px]">npm run seed</code> in{" "}
          <code className="num text-[12px]">server/</code> to create demo stores.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-y border-hairline bg-slate-50/60">
                <th className="label h-10 px-4 pl-6 font-medium">Store</th>
                {categories.map((c) => (
                  <th key={c} className="label h-10 px-4 text-right font-medium">{capitalize(c)}</th>
                ))}
                <th className="label h-10 px-4 pr-6 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {areas.map((area) => {
                const severity = worstSeverity(area._id);
                return (
                  <tr key={area._id}>
                    <td className="px-4 pl-6 py-2.5">
                      <span className="text-[13px] font-medium text-slate-900 block">{area.name}</span>
                      <span className="text-[12px] text-slate-500">{area.city}</span>
                    </td>
                    {categories.map((c) => {
                      const d = demandFor(area._id, c);
                      const pct = d?.surgePercentage ?? 0;
                      return (
                        <td key={c} className={`px-4 py-2.5 text-right ${surgeTone(pct)}`}>
                          <span className="num text-[13px] font-semibold block">{pct}%</span>
                          <span className="num text-[11px] opacity-75">
                            {d ? `${d.currentDemand} / ${d.baselineDemand}` : "—"}
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-4 pr-6 py-2.5 text-right">
                      {severity ? <SurgeBadge severity={severity} size="sm" /> : <span className="badge badge-ok">Normal</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SurgeGrid;
