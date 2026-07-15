import React from "react";

export const ConfidenceMeter = ({ confidence }) => {
  const percentage = Math.round(confidence * 100);
  
  // Decide track color based on confidence level
  let barColor = "bg-brand-blue";
  if (confidence < 0.6) {
    barColor = "bg-amber-500";
  } else if (confidence < 0.4) {
    barColor = "bg-rose-500";
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-xs font-mono font-medium text-slate-500">
        Confidence {percentage}%
      </span>
      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
};
export default ConfidenceMeter;
