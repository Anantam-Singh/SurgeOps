import React from "react";
import { ArrowRight, Sparkles, AlertTriangle, Check, X, Brain } from "lucide-react";
import { ConfidenceMeter } from "./ConfidenceMeter";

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
  const itemLabel = product?.name || `${recommendation.sku?.charAt(0).toUpperCase()}${recommendation.sku?.slice(1)} (category)`;
  const itemSubLabel = product ? `SKU: ${recommendation.sku}` : "Category-level transfer";

  const isApproved = recommendation.status === "accepted" || recommendation.status === "executed";
  const isDismissed = recommendation.status === "rejected";

  return (
    <div
      className={`relative bg-white border rounded-3xl overflow-hidden shadow-xs transition-all duration-300 ${
        isApproved
          ? "border-emerald-500/40 bg-emerald-50/10 shadow-[0_4px_20px_rgba(16,185,129,0.05)]"
          : isDismissed
          ? "border-slate-100 opacity-55 scale-[0.99]"
          : "border-slate-200/60 hover:border-brand-blue/20 hover:shadow-lg"
      }`}
    >
      {/* Visual Header / Route Map */}
      <div className="p-6 border-b border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2">
            <span className="text-[9px] font-black font-mono px-2.5 py-1 rounded-full bg-slate-50 text-slate-500 border border-slate-200/50 uppercase tracking-wider">
              Transfer Dispatch
            </span>
            {isApproved && (
              <span className="text-[9px] font-black text-emerald-600 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/10 tracking-wider">
                DISPATCHED
              </span>
            )}
            {isDismissed && (
              <span className="text-[9px] font-black text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full tracking-wider">
                DISMISSED
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono font-bold text-brand-blue bg-brand-blue/5 px-2.5 py-1 rounded-md border border-brand-coral/25">
            ID: {recommendation._id.toUpperCase()}
          </div>
        </div>

        {/* Transfer Route mapping */}
        <div className="flex items-center gap-3">
          <div className="flex flex-col min-w-[30%]">
            <span className="text-[9px] font-bold text-slate-400 font-sans uppercase tracking-widest">
              From Source
            </span>
            <span className="text-xs font-extrabold text-slate-800 font-display mt-1 block">
              {sourceArea?.name || recommendation.sourceAreaId}
            </span>
          </div>
          <div className="flex-1 flex items-center justify-center">
            <div className="w-full relative flex items-center justify-center py-2">
              <div className="w-full h-px border-t-2 border-dashed border-slate-200/80 absolute"></div>
              <div className="z-10 bg-slate-50 p-2 rounded-full border border-slate-200 text-slate-400 shadow-2xs group-hover:scale-115 transition-transform duration-300">
                <ArrowRight className="w-3.5 h-3.5 text-brand-blue" />
              </div>
            </div>
          </div>
          <div className="flex flex-col text-right min-w-[30%]">
            <span className="text-[9px] font-bold text-slate-400 font-sans uppercase tracking-widest">
              To Target
            </span>
            <span className="text-xs font-extrabold text-slate-800 font-display mt-1 block">
              {targetArea?.name || recommendation.targetAreaId}
            </span>
          </div>
        </div>

        {/* Product specs */}
        <div className="mt-5 bg-slate-50/50 rounded-2xl p-4 flex items-center justify-between border border-slate-100/60 shadow-2xs">
          <div>
            <span className="text-xs font-extrabold text-slate-800 block">
              {itemLabel}
            </span>
            <span className="text-[9px] font-mono text-slate-400 font-bold uppercase mt-1 block">
              {itemSubLabel}
            </span>
          </div>
          <div className="text-right">
            <span className="text-xs font-black text-brand-blue font-mono bg-brand-blue/5 px-2.5 py-1 rounded-full border border-brand-coral/25">
              {recommendation.transferQty} units
            </span>
            <span className="text-[8px] font-bold text-slate-400 block font-mono uppercase tracking-widest mt-1.5">
              Transfer Qty
            </span>
          </div>
        </div>
      </div>

      {/* Structured Reason specs */}
      <div className="p-6 border-b border-slate-100 bg-slate-50/20">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="bg-white border border-slate-200/60 rounded-2xl p-3.5 shadow-2xs">
            <span className="text-xs font-black text-slate-800 block font-mono">
              {recommendation.reason.sourceSurplusUnits}
            </span>
            <span className="text-[8px] font-bold text-slate-400 font-mono uppercase block mt-1 tracking-wider">
              Surplus
            </span>
          </div>
          <div className="bg-white border border-slate-200/60 rounded-2xl p-3.5 shadow-2xs">
            <span className="text-xs font-black text-slate-800 block font-mono">
              {recommendation.reason.distanceKm} km
            </span>
            <span className="text-[8px] font-bold text-slate-400 font-mono uppercase block mt-1 tracking-wider">
              Distance
            </span>
          </div>
          <div className="bg-white border border-slate-200/60 rounded-2xl p-3.5 shadow-2xs">
            <span
              className={`text-xs font-black block font-mono uppercase ${
                recommendation.reason.perishableRisk === "high"
                  ? "text-rose-600"
                  : recommendation.reason.perishableRisk === "medium"
                  ? "text-amber-600"
                  : "text-emerald-600"
              }`}
            >
              {recommendation.reason.perishableRisk}
            </span>
            <span className="text-[8px] font-bold text-slate-400 font-mono uppercase block mt-1 tracking-wider">
              Perish Risk
            </span>
          </div>
        </div>
      </div>

      {/* AI Rationale explanation section */}
      <div className="p-6 bg-white">
        {recommendation.mlPrediction?.trained && (
          <div className="bg-indigo-50/30 border border-indigo-500/15 rounded-2xl p-4 shadow-2xs mb-4">
            <div className="flex items-center gap-1.5 text-indigo-600 font-black text-[10px] mb-1.5 uppercase tracking-wider font-sans">
              <Brain className="w-3.5 h-3.5 text-indigo-500" />
              ML Demand Forecast
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-600 font-sans font-medium">
              <span>
                Predicted next-window demand:{" "}
                <strong className="text-slate-800 font-mono">
                  {recommendation.mlPrediction.predictedDemand} units
                </strong>
              </span>
              <span className="font-mono text-indigo-600 font-bold">
                {Math.round((recommendation.mlPrediction.confidence ?? 0) * 100)}% conf.
              </span>
            </div>
            {recommendation.mlPrediction.topFeatures?.length > 0 && (
              <div className="text-[10px] text-slate-400 font-mono mt-1.5">
                Top drivers: {recommendation.mlPrediction.topFeatures.map((f) => f.name).join(", ")}
              </div>
            )}
          </div>
        )}
        {showRationale && recommendation.aiRationale ? (
          <div className="bg-[#fcfdfe] border border-amber-500/15 rounded-2xl p-4 shadow-2xs relative overflow-hidden group/ai">
            <div className="absolute top-0 right-0 w-24 h-24 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />
            <div className="flex items-center gap-1.5 text-amber-600 font-black text-[10px] mb-1.5 uppercase tracking-wider font-sans">
              <Sparkles className="w-3.5 h-3.5 text-amber-500 fill-amber-500/20" />
              Intelligence Core Rationale
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed font-sans font-medium italic">
              "{recommendation.aiRationale}"
            </p>
          </div>
        ) : (
          <div className="bg-amber-50/25 border border-amber-500/15 rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-amber-700 font-black text-[10px] mb-1.5 uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              Transfer Optimization Logic
            </div>
            <p className="text-[11px] text-amber-800 font-medium leading-relaxed font-sans">
              System algorithm recommendation. Sourced from optimal nearby fulfillment centers to mitigate stockouts.
            </p>
          </div>
        )}

        {/* Confidence Meter */}
        <div className="mt-5">
          <ConfidenceMeter confidence={recommendation.confidence} />
        </div>

        {/* Card Actions */}
        {!isApproved && !isDismissed && (
          <div className="flex items-center gap-3 mt-6 pt-5 border-t border-slate-100">
            <button
              onClick={() => onDismiss(recommendation._id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-black text-slate-500 bg-slate-50 hover:bg-slate-100 border border-slate-200/85 rounded-full transition-all cursor-pointer font-sans"
            >
              <X className="w-3.5 h-3.5" />
              Dismiss
            </button>
            <button
              onClick={() => onApprove(recommendation._id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-black text-white bg-brand-blue hover:bg-brand-blue/90 rounded-full shadow-[0_4px_12px_rgba(10,33,192,0.15)] transition-all cursor-pointer font-sans"
            >
              <Check className="w-3.5 h-3.5" />
              Approve Dispatch
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
export default RecommendationCard;
