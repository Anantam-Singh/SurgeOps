import React, { useState } from "react";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";

/**
 * KpiCard
 * @param {object} [history] - optional real time-series data keyed by period,
 *   e.g. { "12H": [{val, time}, ...], "24H": [...] }. The sparkline only
 *   renders when real history is supplied — no fabricated telemetry.
 */
export const KpiCard = ({ label, value, trend, icon, onClick, history }) => {
  const periods = history ? Object.keys(history) : [];
  const [period, setPeriod] = useState(periods[0]);
  const [hoveredPoint, setHoveredPoint] = useState(null);

  const data = history?.[period] ?? [];
  const hasSparkline = data.length > 1;

  const maxVal = hasSparkline ? Math.max(...data.map((d) => d.val), 1) : 1;
  const minVal = hasSparkline ? Math.min(...data.map((d) => d.val), 0) : 0;
  const valRange = maxVal - minVal || 1;

  // Layout calculations for custom SVG sparkline
  const svgWidth = 260;
  const svgHeight = 44;
  const paddingX = 8;
  const paddingY = 6;
  const chartWidth = svgWidth - paddingX * 2;
  const chartHeight = svgHeight - paddingY * 2;

  // Map data point to SVG coordinate
  const getCoords = (index) => {
    const x = paddingX + (index / (data.length - 1 || 1)) * chartWidth;
    const item = data[index];
    const y = paddingY + chartHeight - ((item.val - minVal) / valRange) * chartHeight;
    return { x, y };
  };

  // Build SVG path
  let pathD = "";
  let areaD = "";
  if (hasSparkline) {
    const firstPoint = getCoords(0);
    pathD = `M ${firstPoint.x} ${firstPoint.y}`;
    areaD = `M ${firstPoint.x} ${svgHeight} L ${firstPoint.x} ${firstPoint.y}`;

    for (let i = 1; i < data.length; i++) {
      const pt = getCoords(i);
      pathD += ` L ${pt.x} ${pt.y}`;
      areaD += ` L ${pt.x} ${pt.y}`;
    }
    const lastPoint = getCoords(data.length - 1);
    areaD += ` L ${lastPoint.x} ${svgHeight} Z`;
  }

  // Handle mouse moves for telemetry hover
  const handleMouseMove = (e) => {
    if (!hasSparkline) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const relativeX = (x - paddingX) / chartWidth;
    let idx = Math.round(relativeX * (data.length - 1));
    idx = Math.max(0, Math.min(data.length - 1, idx));
    const pt = getCoords(idx);
    setHoveredPoint({
      index: idx,
      svgX: pt.x,
      svgY: pt.y,
      val: data[idx].val,
      time: data[idx].time,
    });
  };

  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick()) : undefined}
      className={`card card-p flex flex-col select-none transition-colors ${
        onClick
          ? "cursor-pointer hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2"
          : ""
      }`}
    >
      {/* Label row — the icon is a quiet monochrome marker, not a colour block.
          The metric is the only thing meant to catch the eye. */}
      <div className="flex items-center justify-between gap-2">
        <span className="label">{label}</span>
        {icon && <span className="text-slate-300 shrink-0">{icon}</span>}
      </div>

      <div className="mt-3">
        <span className="stat">{hoveredPoint ? hoveredPoint.val.toLocaleString() : value}</span>
        {hoveredPoint && (
          <span className="num text-[11px] text-slate-500 block mt-1.5">{hoveredPoint.time}</span>
        )}
      </div>

      {/* Delta row */}
      {!hoveredPoint && trend && (
        <div className="flex items-center gap-1.5 mt-2.5">
          <span
            className={`inline-flex items-center gap-1 text-[13px] font-medium ${
              trend.type === "increase"
                ? "text-emerald-600"
                : trend.type === "decrease"
                ? "text-rose-600"
                : "text-slate-500"
            }`}
          >
            {trend.type === "increase" ? (
              <ArrowUpRight className="w-3.5 h-3.5" />
            ) : trend.type === "decrease" ? (
              <ArrowDownRight className="w-3.5 h-3.5" />
            ) : (
              <Minus className="w-3.5 h-3.5" />
            )}
            {trend.text}
          </span>
        </div>
      )}

      {/* Sparkline — real history only */}
      {hasSparkline && (
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="label-faint">Recent trend</span>
            {periods.length > 1 && (
              <div className="flex items-center gap-0.5 bg-slate-100/70 p-0.5 rounded-md">
                {periods.map((p) => (
                  <button
                    key={p}
                    onClick={(e) => {
                      e.stopPropagation(); // Avoid triggering card click
                      setPeriod(p);
                      setHoveredPoint(null);
                    }}
                    className={`num text-[10px] font-semibold px-2 py-0.5 rounded transition-colors cursor-pointer ${
                      period === p ? "bg-white text-accent shadow-2xs" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Custom SVG Sparkline Area */}
          <div
            className="relative h-11 w-full overflow-visible cursor-crosshair"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoveredPoint(null)}
          >
            <svg className="w-full h-full overflow-visible">
              <defs>
                <linearGradient id={`grad-${label.replace(/\s+/g, "-")}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Area under the line */}
              {areaD && <path d={areaD} fill={`url(#grad-${label.replace(/\s+/g, "-")})`} />}

              {/* Sparkline curve */}
              {pathD && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Hover Guides */}
              {hoveredPoint && (
                <>
                  <line
                    x1={hoveredPoint.svgX}
                    y1="0"
                    x2={hoveredPoint.svgX}
                    y2={svgHeight}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  <circle
                    cx={hoveredPoint.svgX}
                    cy={hoveredPoint.svgY}
                    r="4"
                    fill="var(--color-accent)"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </>
              )}

              {/* Normal Endpoint marker (if not hovering) */}
              {!hoveredPoint && (
                <circle
                  cx={getCoords(data.length - 1).x}
                  cy={getCoords(data.length - 1).y}
                  r="3.5"
                  fill="var(--color-accent)"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              )}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};

export default KpiCard;
