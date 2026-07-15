import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { RecommendationCard } from "../../components/RecommendationCard";
import { Sparkles, History, Compass, CheckCircle2, XCircle, Sparkle } from "lucide-react";

export const RecommendationsView = () => {
  const {
    areas,
    products,
    recommendations,
    aiEnabled,
    setAiEnabled,
    updateRecommendationStatus
  } = usePlatform();

  const [activeTab, setActiveTab] = useState("pending");

  const pendingRecommendations = recommendations.filter((r) => r.status === "suggested");
  const processedRecommendations = recommendations.filter((r) => r.status !== "suggested");

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
            Inventory Transfer Recommendations
          </h2>
          <p className="text-xs text-slate-500 font-sans mt-0.5">
            Suggested source-to-target dispatch routing designed to resolve stock deficits at active demand hotspots.
          </p>
        </div>

        {/* Global AI toggle to simulate Section 3.5 fallback conditions */}
        <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-full px-5 py-2.5 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Sparkle className={`w-4 h-4 ${aiEnabled ? "text-brand-blue fill-brand-cyan/40 animate-spin" : "text-slate-400"}`} />
            <span>AI Rationales</span>
          </div>
          <button
            onClick={() => setAiEnabled(!aiEnabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
              aiEnabled ? "bg-brand-blue" : "bg-slate-200"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                aiEnabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-slate-200">
        <div className="flex gap-6">
          <button
            onClick={() => setActiveTab("pending")}
            className={`py-3 text-sm font-bold border-b-2 font-sans transition-all flex items-center gap-2 px-1 cursor-pointer ${
              activeTab === "pending"
                ? "border-brand-blue text-brand-blue"
                : "border-transparent text-slate-400 hover:text-slate-600"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Suggested Dispatches ({pendingRecommendations.length})
          </button>
          <button
            onClick={() => setActiveTab("history")}
            className={`py-3 text-sm font-bold border-b-2 font-sans transition-all flex items-center gap-2 px-1 cursor-pointer ${
              activeTab === "history"
                ? "border-brand-blue text-brand-blue"
                : "border-transparent text-slate-400 hover:text-slate-600"
            }`}
          >
            <History className="w-4 h-4" />
            Routing History / Audit Logs ({processedRecommendations.length})
          </button>
        </div>
      </div>

      {/* Main Tab Panels */}
      {activeTab === "pending" ? (
        <div className="space-y-4">
          {pendingRecommendations.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {pendingRecommendations.map((rec) => (
                <RecommendationCard
                  key={rec._id}
                  recommendation={rec}
                  areas={areas}
                  products={products}
                  showRationale={aiEnabled}
                  onApprove={(id) => updateRecommendationStatus(id, "accepted")}
                  onDismiss={(id) => updateRecommendationStatus(id, "rejected")}
                />
              ))}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-[2rem] p-12 text-center text-slate-400 font-sans max-w-xl mx-auto space-y-3 shadow-sm">
              <Compass className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-800">No Dispatches Recommended</h4>
              <p className="text-xs text-slate-500 leading-relaxed font-medium">
                Fulfillment centers are in balance. When a localized order burst triggers a surge alert, the system will calculate the nearest stock pool with high surplus to formulate recommendations.
              </p>
            </div>
          )}
        </div>
      ) : (
        /* History & Audits panel */
        <div className="bg-white border border-slate-200 rounded-[2rem] overflow-hidden shadow-sm">
          {processedRecommendations.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {processedRecommendations.map((rec) => {
                const source = areas.find((a) => a._id === rec.sourceAreaId);
                const target = areas.find((a) => a._id === rec.targetAreaId);
                // Category-level recs have no matching product — show the category name.
                const product = products.find((p) => p.sku === rec.sku);
                const itemName = product?.name || rec.sku;
                const isApproved = rec.status === "accepted" || rec.status === "executed";

                return (
                  <div key={rec._id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-sm hover:bg-slate-50/40 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-xl ${isApproved ? "bg-emerald-50 text-emerald-600" : "bg-slate-150 text-slate-400"}`}>
                        {isApproved ? <CheckCircle2 className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="font-bold text-slate-800">
                          {isApproved ? "Approved" : "Dismissed"} Dispatch
                        </div>
                        <div className="text-xs text-slate-500 font-medium mt-0.5">
                          {rec.transferQty} units of <span className="text-slate-800 font-bold capitalize">{itemName}</span> from {source?.name || "—"} to {target?.name || "—"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-slate-400">
                        Confidence {Math.round((rec.confidence ?? 0) * 100)}%
                      </span>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono ${isApproved ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {rec.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-12 text-center text-slate-400 font-sans text-xs font-semibold">
              Audit log is empty. Approve or dismiss recommendations to view logs.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
export default RecommendationsView;
