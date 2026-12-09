import React from "react";

export const ConfidenceMeter = ({ confidence }) => {
  const value = Number(confidence) || 0;
  const percentage = Math.round(value * 100);

  // Lowest band must be tested first — the previous order put `< 0.6` ahead of
  // `< 0.4`, so the rose (low-confidence) branch was unreachable.
  let barColor = "bg-accent";
  if (value < 0.4) {
    barColor = "bg-rose-500";
  } else if (value < 0.6) {
    barColor = "bg-amber-500";
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-[12px] text-slate-500 shrink-0">
        Confidence <span className="num text-slate-700 font-medium">{percentage}%</span>
      </span>
      <div
        className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Recommendation confidence"
      >
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
};
export default ConfidenceMeter;
