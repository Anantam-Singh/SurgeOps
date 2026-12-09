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
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="page-title">Inventory Transfer Recommendations</h2>
          <p className="page-sub">
            Suggested source-to-target dispatch routing designed to resolve stock deficits at active demand hotspots.
          </p>
        </div>

        <label className="flex items-center gap-2 cursor-pointer shrink-0">
          <Sparkle className={`w-4 h-4 ${aiEnabled ? "text-accent" : "text-slate-500"}`} />
          <span className="text-[13px] font-medium text-slate-700">AI rationales</span>
          <button
            type="button"
            role="switch"
            aria-checked={aiEnabled}
            onClick={() => setAiEnabled(!aiEnabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 ${
                aiEnabled ? "bg-accent" : "bg-slate-300"
              }`}
          >
            <span
              className={`pointer-events-none absolute top-0.5 left-0.5 inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                aiEnabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </label>
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-slate-200">
        <div className="flex gap-6">
          {[
            { id: "pending", icon: Sparkles, label: "Suggested", count: pendingRecommendations.length },
            { id: "history", icon: History, label: "History", count: processedRecommendations.length },
          ].map(({ id, icon: Icon, label, count }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              aria-current={activeTab === id ? "true" : undefined}
              className={`py-3 -mb-px text-[13px] font-semibold border-b-2 transition-colors flex items-center gap-2 px-1 cursor-pointer
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-t ${
                  activeTab === id
                    ? "border-accent text-accent"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
            >
              <Icon className="w-4 h-4" />
              {label}
              <span className="num text-[11px] text-slate-500">{count}</span>
            </button>
          ))}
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
            <div className="card p-12 text-center max-w-xl mx-auto">
              <Compass className="w-9 h-9 text-slate-300 mx-auto" />
              <h4 className="text-[15px] font-semibold text-slate-900 mt-3">No dispatches recommended</h4>
              <p className="text-[13px] text-slate-500 leading-relaxed mt-1.5">
                Fulfillment centers are in balance. When a localized order burst triggers a surge alert, the system
                finds the nearest outlet with surplus and proposes a transfer here.
              </p>
            </div>
          )}
        </div>
      ) : (
        /* History & Audits panel */
        <div className="card overflow-hidden">
          {processedRecommendations.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {processedRecommendations.map((rec) => {
                const source = areas.find((a) => a._id === rec.sourceAreaId);
                const target = areas.find((a) => a._id === rec.targetAreaId);
                // Category-level recs have no matching product — name the
                // products in that category rather than showing the raw slug.
                const product = products.find((p) => p.sku === rec.sku);
                const inCategory = products.filter((p) => p.category === rec.sku);
                const itemName =
                  product?.name || (inCategory.length ? inCategory.map((p) => p.name).join(", ") : rec.sku);
                const isApproved = rec.status === "accepted" || rec.status === "executed";

                return (
                  <div
                    key={rec._id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {isApproved ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-slate-300 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-slate-900">
                          {isApproved ? "Approved" : "Dismissed"} dispatch
                        </div>
                        <div className="text-[12px] text-slate-500 mt-0.5 truncate">
                          <span className="num">{rec.transferQty}</span> units of {itemName} ·{" "}
                          {source?.name || "—"} → {target?.name || "—"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="num text-[12px] text-slate-500">
                        {Math.round((rec.confidence ?? 0) * 100)}%
                      </span>
                      <span className={`badge ${isApproved ? "badge-ok" : "badge-neutral"} capitalize`}>
                        {rec.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-12 text-center">
              <p className="text-[13px] font-semibold text-slate-700">Nothing in the audit log yet</p>
              <p className="text-[12px] text-slate-500 mt-1">
                Approve or dismiss a recommendation and it will appear here.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
export default RecommendationsView;
