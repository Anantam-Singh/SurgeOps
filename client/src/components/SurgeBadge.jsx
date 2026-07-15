import React from "react";

export const SurgeBadge = ({ severity, size = "md" }) => {
  const styles = {
    critical: {
      bg: "bg-rose-50 border-rose-100 text-rose-700",
      dot: "bg-rose-500",
      label: "CRITICAL"
    },
    high: {
      bg: "bg-amber-50 border-amber-100 text-amber-700",
      dot: "bg-amber-500",
      label: "HIGH"
    },
    warning: {
      bg: "bg-yellow-50 border-yellow-100 text-yellow-800",
      dot: "bg-yellow-500",
      label: "WARNING"
    },
    watch: {
      bg: "bg-sky-50 border-sky-100 text-sky-700",
      dot: "bg-sky-500",
      label: "WATCH"
    }
  };

  const current = styles[severity] || styles.watch;

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold font-mono rounded-full border ${
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs"
      } ${current.bg}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${current.dot}`}></span>
      {current.label}
    </span>
  );
};
export default SurgeBadge;
