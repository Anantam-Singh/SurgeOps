import React from "react";
import { ArrowRight, Sparkles, AlertTriangle, Check, X, Brain } from "lucide-react";
import { ConfidenceMeter } from "./ConfidenceMeter";
import { featureLabel } from "../lib/format";

export const RecommendationCard = ({
  recommendation,
  areas,
  products,
  onApprove,
  onDismiss,
  showRationale = true
}) => {
  const sourceArea = areas.find((a) => a._id === recommendation.sourceAreaId);
  const targetArea = areas.find((a) => a._id === recommendation.targetAreaId);
  // Category-level recommendations (the normal case) store the category name in
  // `sku`, so a product lookup misses — fall back to a category presentation
  // instead of a meaningless "Premium Item" placeholder.
  const product = products.find((p) => p.sku === recommendation.sku);
  // Category-level recommendations store the category name in `sku`, so a SKU
  // lookup misses — name the actual products in that category instead of showing
  // the raw category slug.
  const categoryProducts = products.filter((p) => p.category === recommendation.sku);
  const itemLabel =
    product?.name ||
    (categoryProducts.length
      ? categoryProducts.map((p) => p.name).join(", ")
      : `${recommendation.sku?.charAt(0).toUpperCase()}${recommendation.sku?.slice(1)}`);
  const itemSubLabel = product ? `SKU ${recommendation.sku}` : `${recommendation.sku} · category transfer`;

  const isApproved = recommendation.status === "accepted" || recommendation.status === "executed";
  const isDismissed = recommendation.status === "rejected";

  return (
    <div
      className={`card overflow-hidden transition-colors ${
        isApproved
          ? "border-emerald-500/40"
          : isDismissed
          ? "opacity-60"
          : "hover:border-accent/30"
      }`}
    >
      {/* Header / Route */}
      <div className="p-5 border-b border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <span className="label">Transfer dispatch</span>
            {isApproved && <span className="badge badge-ok">Dispatched</span>}
            {isDismissed && <span className="badge badge-neutral">Dismissed</span>}
          </div>
          <span className="num text-[11px] text-slate-500" title={recommendation._id}>
            {recommendation._id.slice(-6)}
          </span>
        </div>

        {/* Route: source → target */}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <span className="label-faint block">From</span>
            <span className="text-[13px] font-semibold text-slate-900 mt-0.5 block truncate">
              {sourceArea?.name || recommendation.sourceAreaId || "—"}
            </span>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-300 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-right">
            <span className="label-faint block">To</span>
            <span className="text-[13px] font-semibold text-slate-900 mt-0.5 block truncate">
              {targetArea?.name || recommendation.targetAreaId}
            </span>
          </div>
        </div>

        {/* What is moving */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3.5">
          <div className="min-w-0">
            <span className="text-[13px] font-semibold text-slate-900 block truncate">{itemLabel}</span>
            <span className="text-[12px] text-slate-500 block">{itemSubLabel}</span>
          </div>
          <div className="text-right shrink-0">
            <span className="num text-[15px] font-semibold text-slate-900 block">
              {recommendation.transferQty}
            </span>
            <span className="text-[11px] text-slate-500 block">units</span>
          </div>
        </div>
      </div>

      {/* Structured reason */}
      <div className="px-5 py-4 border-b border-slate-100 grid grid-cols-3 gap-4">
        <div>
          <span className="label-faint block">Surplus</span>
          <span className="num text-[13px] font-medium text-slate-900 mt-0.5 block">
            {recommendation.reason.sourceSurplusUnits ?? "—"}
          </span>
        </div>
        <div>
          <span className="label-faint block">Distance</span>
          <span className="num text-[13px] font-medium text-slate-900 mt-0.5 block">
            {recommendation.reason.distanceKm != null ? `${recommendation.reason.distanceKm} km` : "—"}
          </span>
        </div>
        <div>
          <span className="label-faint block">Perish risk</span>
          <span
            className={`text-[13px] font-medium mt-0.5 block capitalize ${
              recommendation.reason.perishableRisk === "high"
                ? "text-rose-600"
                : recommendation.reason.perishableRisk === "medium"
                ? "text-amber-600"
                : "text-emerald-600"
            }`}
          >
            {recommendation.reason.perishableRisk}
          </span>
        </div>
      </div>

      {/* AI Rationale explanation section */}
      <div className="p-5 space-y-4">
        {recommendation.mlPrediction?.trained && (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5">
              <Brain className="w-3.5 h-3.5 text-slate-500" />
              <span className="label">ML demand forecast</span>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-[13px] text-slate-600">
              <span>
                Next window:{" "}
                <span className="num font-medium text-slate-900">
                  {recommendation.mlPrediction.predictedDemand} units
                </span>
              </span>
              <span className="num text-[12px] text-slate-500 shrink-0">
                {Math.round((recommendation.mlPrediction.confidence ?? 0) * 100)}% conf.
              </span>
            </div>
            {recommendation.mlPrediction.topFeatures?.length > 0 && (
              <p className="text-[12px] text-slate-500 mt-1">
                Drivers: {recommendation.mlPrediction.topFeatures.map((f) => featureLabel(f.name)).join(", ")}
              </p>
            )}
          </div>
        )}

        {showRationale && recommendation.aiRationale ? (
          <div className="rounded-xl bg-slate-50 p-4">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-500" />
              <span className="label">Rationale</span>
            </div>
            <p className="text-[13px] text-slate-600 leading-relaxed">{recommendation.aiRationale}</p>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 p-4">
            <div className="flex items-center gap-1.5 mb-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-slate-500" />
              <span className="label">Transfer logic</span>
            </div>
            <p className="text-[13px] text-slate-600 leading-relaxed">
              Sourced from the nearest fulfillment center with sufficient surplus to cover the deficit.
            </p>
          </div>
        )}

        <ConfidenceMeter confidence={recommendation.confidence} />

        {/* Card Actions */}
        {!isApproved && !isDismissed && (
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
            <button onClick={() => onDismiss(recommendation._id)} className="btn btn-ghost">
              <X className="w-3.5 h-3.5" />
              Dismiss
            </button>
            <button onClick={() => onApprove(recommendation._id)} className="btn btn-primary">
              <Check className="w-3.5 h-3.5" />
              Approve dispatch
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
export default RecommendationCard;
