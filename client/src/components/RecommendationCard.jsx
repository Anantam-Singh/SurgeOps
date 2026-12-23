import React from "react";
import { ArrowRight, Check, X } from "lucide-react";
import { capitalize } from "../lib/format";

const units = (n) => `${n} ${n === 1 ? "unit" : "units"}`;

/** When the shelf will be empty, in words. */
function headline(category, reason) {
  const what = capitalize(category);
  if (reason.targetStock === 0) return `${what}: sold out`;
  if (reason.hoursLeft != null) return `${what} will run out in about ${reason.hoursLeft} h`;
  return reason.planHours ? `${what} may run short within a day` : `${what}: low stock`;
}

/** Stock now, and what the store itself will sell of it. */
const Side = ({ label, name, stock, sales, hours, align = "" }) => (
  <div className={`min-w-0 flex-1 ${align}`}>
    <span className="label-faint block">{label}</span>
    <span className="text-[13px] font-semibold text-slate-900 mt-0.5 block truncate">{name}</span>
    {stock != null && (
      <span className="text-[12px] text-slate-500 block">
        Has <span className="num font-medium text-slate-800">{stock}</span>, will sell{" "}
        <span className="num font-medium text-slate-800">{sales}</span> in {hours} h
      </span>
    )}
  </div>
);

/** One suggested move of stock: what runs short, who sends it, and why that store. */
export const RecommendationCard = ({ recommendation: rec, areas, products, onApprove, onDismiss }) => {
  const reason = rec.reason ?? {};
  const nameOf = (id) => areas.find((a) => a._id === id)?.name || id;
  const product = products.find((p) => p.sku === rec.sku);
  const isApproved = rec.status === "accepted" || rec.status === "executed";
  const isDismissed = rec.status === "rejected";
  const hasSource = Boolean(rec.sourceAreaId) && rec.transferQty > 0;
  const urgent = reason.targetStock === 0 || (reason.hoursLeft != null && reason.hoursLeft <= 6);

  return (
    <article className={`card overflow-hidden flex flex-col ${isApproved ? "border-emerald-500/40" : isDismissed ? "opacity-60" : ""}`}>
      <div className="p-5 flex-1 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h4 className={`text-[15px] font-semibold ${urgent ? "text-rose-700" : "text-slate-900"}`}>
            {headline(product?.name ?? rec.sku, reason)}
          </h4>
          <div className="flex gap-1.5">
            {rec.alertId && <span className="badge badge-warn">Surge</span>}
            {isApproved && <span className="badge badge-ok">Sent</span>}
            {isDismissed && <span className="badge badge-neutral">Dismissed</span>}
          </div>
        </div>

        <div className="flex items-start gap-3">
          {hasSource ? (
            <>
              <Side label="From" name={nameOf(rec.sourceAreaId)} stock={reason.sourceStock} sales={reason.sourceSales} hours={reason.planHours} />
              <div className="shrink-0 text-center pt-3">
                <span className="num text-[13px] font-semibold text-accent block">{rec.transferQty}</span>
                <ArrowRight className="w-4 h-4 text-accent mx-auto" aria-label="to" />
              </div>
            </>
          ) : null}
          <Side
            label={hasSource ? "To" : "Store"}
            name={nameOf(rec.targetAreaId)}
            stock={reason.targetStock}
            sales={reason.targetSales}
            hours={reason.planHours}
            align={hasSource ? "text-right" : ""}
          />
        </div>

        {rec.aiRationale && <p className="text-[13px] text-slate-600 leading-relaxed">{rec.aiRationale}</p>}

        {reason.otherOptions?.length > 0 && (
          <details className="text-[12px] text-slate-500">
            <summary className="cursor-pointer select-none font-medium text-slate-700">Other stores compared</summary>
            <ul className="mt-1.5 space-y-1">
              {[{ areaId: rec.sourceAreaId, units: rec.transferQty, salesSaved: reason.salesSaved, distanceKm: reason.distanceKm, chosen: true }, ...reason.otherOptions].map((o) => (
                <li key={o.areaId} className="flex justify-between gap-3">
                  <span className={o.chosen ? "font-medium text-slate-800" : ""}>{nameOf(o.areaId)}{o.chosen && " (chosen)"}</span>
                  <span className="shrink-0">
                    can send {o.units}, saves {o.salesSaved} {o.salesSaved === 1 ? "sale" : "sales"}, {o.distanceKm} km
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {!isApproved && !isDismissed && (
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={() => onDismiss(rec._id)} className="btn btn-ghost">
            <X className="w-3.5 h-3.5" />
            Dismiss
          </button>
          {hasSource && (
            <button onClick={() => onApprove(rec._id)} className="btn btn-primary">
              <Check className="w-3.5 h-3.5" />
              Send {units(rec.transferQty)}
            </button>
          )}
        </div>
      )}
    </article>
  );
};
export default RecommendationCard;
