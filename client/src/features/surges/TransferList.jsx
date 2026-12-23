import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { RecommendationCard } from "../../components/RecommendationCard";

/** Stock transfers the engine proposes in response to surges. */
export const TransferList = () => {
  const { areas, products, recommendations, setRecommendationStatus } = usePlatform();

  const [error, setError] = useState(null);

  // Approving can fail: for linked stores the Inventory app makes the move.
  const setStatus = async (id, status) => {
    setError(null);
    try {
      await setRecommendationStatus(id, status);
    } catch (err) {
      setError(err.message || "The transfer couldn't be updated.");
    }
  };

  const pending = recommendations.filter((r) => r.status === "suggested");
  const handled = recommendations.length - pending.length;

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className="section-title">Proposed stock transfers</h3>
          <p className="text-[12px] text-slate-500 mt-0.5">
            For each surge, the engine forecasts demand with the ML model and suggests moving surplus stock from a nearby store.
          </p>
        </div>
        <span className="text-[12px] text-slate-500 shrink-0">
          <span className="num font-medium text-slate-700">{pending.length}</span> pending
          {handled > 0 && <> · <span className="num">{handled}</span> handled</>}
        </span>
      </div>

      {error && <p role="alert" className="text-[13px] rounded-lg px-3 py-2 bg-rose-50 text-rose-700">{error}</p>}

      {pending.length === 0 ? (
        <div className="card py-10 text-center text-[13px] text-slate-500">
          No pending transfers. They appear here when a surge leaves a store short of stock.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {pending.map((rec) => (
            <RecommendationCard
              key={rec._id}
              recommendation={rec}
              areas={areas}
              products={products}
              onApprove={(id) => setStatus(id, "accepted")}
              onDismiss={(id) => setStatus(id, "rejected")}
            />
          ))}
        </div>
      )}
    </section>
  );
};

export default TransferList;
