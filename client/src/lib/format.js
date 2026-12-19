// Small display helpers shared by the surge views.

export function timeAgo(value) {
  if (!value) return "—";
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

// Colour bands for a surge percentage (cosmetic only — the backend's own
// threshold decides whether an alert is raised).
export function surgeTone(pct) {
  if (pct >= 100) return "text-rose-700 bg-rose-50";
  if (pct >= 60) return "text-amber-700 bg-amber-50";
  if (pct >= 40) return "text-yellow-800 bg-yellow-50";
  if (pct >= 20) return "text-sky-700 bg-sky-50";
  return "text-slate-500";
}

// Human-readable names for the ML model's feature keys.
const FEATURE_LABELS = {
  hourOfDay: "Hour of day",
  dayOfWeek: "Day of week",
  isWeekend: "Weekend",
  categoryIndex: "Category",
  areaUtilizationPct: "Store utilization",
  weatherMultiplier: "Weather",
  festivalMultiplier: "Festival",
  recentVelocity: "Recent order velocity",
  sameHourMedian: "Usual demand this hour",
  expectedDemand: "Usual demand × festival",
  profileDemand: "Store's usual volume now",
  recentVsProfile: "Last hour vs normal",
  priorVelocity: "Velocity 2h ago",
  priorVsProfile: "2h ago vs normal",
  thirdHourVsProfile: "3h ago vs normal",
};

export const featureLabel = (name) =>
  FEATURE_LABELS[name] || capitalize(String(name).replace(/([A-Z])/g, " $1").toLowerCase());
