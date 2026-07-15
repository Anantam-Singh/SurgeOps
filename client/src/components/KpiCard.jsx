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
      className={`bg-white border border-slate-200/60 rounded-3xl p-5 shadow-xs hover:shadow-lg hover:border-brand-blue/35 transition-all duration-300 relative overflow-hidden group select-none ${onClick ? "cursor-pointer" : ""}`}
    >
      {/* Absolute subtle background gradient decoration */}
      <div className="absolute top-0 right-0 w-32 h-32 bg-brand-blue/5 rounded-full blur-3xl pointer-events-none group-hover:bg-brand-blue/8 transition-colors" />

      {/* Header section with category name and badge */}
      <div className="flex items-center justify-between mb-3.5 relative z-10">
        <span className="text-[10px] font-black text-slate-400 tracking-widest uppercase font-mono">
          {label}
        </span>
        {icon && (
          <div className="text-brand-blue bg-brand-blue/5 p-2 rounded-2xl border border-brand-blue/10 group-hover:scale-110 transition-transform duration-300">
            {icon}
          </div>
        )}
      </div>

      {/* Numerical metric presentation */}
      <div className="flex items-baseline justify-between gap-2 relative z-10">
        <div>
          <span className="text-3xl font-black tracking-tight text-slate-900 font-display group-hover:text-brand-blue transition-colors duration-200">
            {hoveredPoint ? hoveredPoint.val.toLocaleString() : value}
          </span>
          {hoveredPoint && (
            <span className="text-[10px] font-bold text-brand-cyan font-mono block mt-0.5 tracking-tight uppercase animate-fade-in">
              {hoveredPoint.time}
            </span>
          )}
        </div>

        {!hoveredPoint && trend && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold font-mono tracking-wide ${
              trend.type === "increase"
                ? "bg-emerald-500/10 text-emerald-700 border border-emerald-500/10"
                : trend.type === "decrease"
                ? "bg-rose-500/10 text-rose-700 border border-rose-500/10"
                : "bg-slate-500/10 text-slate-700 border border-slate-500/10"
            }`}
          >
            {trend.type === "increase" ? (
              <ArrowUpRight className="w-3 h-3 text-emerald-600" />
            ) : trend.type === "decrease" ? (
              <ArrowDownRight className="w-3 h-3 text-rose-600" />
            ) : (
              <Minus className="w-3 h-3 text-slate-500" />
            )}
            {trend.text}
          </span>
        )}
      </div>

      {/* Sparkline — real history only */}
      {hasSparkline && (
        <div className="mt-4 pt-4 border-t border-slate-100/60 relative z-10">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-sans">
              Recent Trend
            </span>
            {periods.length > 1 && (
              <div className="flex items-center gap-1 bg-slate-50 p-0.5 rounded-lg border border-slate-200/50">
                {periods.map((p) => (
                  <button
                    key={p}
                    onClick={(e) => {
                      e.stopPropagation(); // Avoid triggering card click
                      setPeriod(p);
                      setHoveredPoint(null);
                    }}
                    className={`text-[8px] font-extrabold px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      period === p
                        ? "bg-brand-blue text-white shadow-2xs"
                        : "text-slate-400 hover:text-slate-700"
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
                  <stop offset="0%" stopColor="var(--color-brand-blue)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--color-brand-blue)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Area under the line */}
              {areaD && <path d={areaD} fill={`url(#grad-${label.replace(/\s+/g, "-")})`} />}

              {/* Sparkline curve */}
              {pathD && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--color-brand-blue)"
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
                    stroke="var(--color-brand-coral)"
                    strokeWidth="1.2"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={hoveredPoint.svgX}
                    cy={hoveredPoint.svgY}
                    r="4"
                    fill="var(--color-brand-cyan)"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    className="shadow-xs"
                  />
                </>
              )}

              {/* Normal Endpoint marker (if not hovering) */}
              {!hoveredPoint && (
                <circle
                  cx={getCoords(data.length - 1).x}
                  cy={getCoords(data.length - 1).y}
                  r="3.5"
                  fill="var(--color-brand-blue)"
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
