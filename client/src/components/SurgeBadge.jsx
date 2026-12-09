import React from "react";

export const SurgeBadge = ({ severity, size = "md" }) => {
  const styles = {
    critical: { bg: "bg-rose-50 text-rose-700", dot: "bg-rose-500", label: "Critical" },
    high: { bg: "bg-amber-50 text-amber-700", dot: "bg-amber-500", label: "High" },
    warning: { bg: "bg-yellow-50 text-yellow-800", dot: "bg-yellow-500", label: "Warning" },
    watch: { bg: "bg-sky-50 text-sky-700", dot: "bg-sky-500", label: "Watch" },
  };

  const current = styles[severity] || styles.watch;

  return (
    // No pulsing dot: on a monitoring surface a permanently animated badge
    // trains the operator to tune out movement (see DESIGN.md).
    <span className={`badge ${current.bg} ${size === "sm" ? "px-2 py-0.5" : ""}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${current.dot}`} aria-hidden="true" />
      {current.label}
    </span>
  );
};
export default SurgeBadge;
