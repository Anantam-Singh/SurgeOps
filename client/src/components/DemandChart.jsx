import React, { useState } from "react";

export const DemandChart = ({ type, data, title }) => {
  const [hoveredIndex, setHoveredIndex] = useState(null);

  if (!data || data.length === 0) {
    return (
      <div className="bg-white border border-slate-100 rounded-xl p-8 text-center text-slate-400 font-sans">
        No demand trend data available.
      </div>
    );
  }

  // --- SVG Dimensions ---
  // Bar mode grows with the number of bars instead of squeezing them into a
  // fixed width — otherwise labels overlap into an unreadable mess once
  // there are more than ~6 areas/categories (see DemandChart usage in
  // AnalyticsView). The chart scrolls horizontally on narrow viewports.
  const minSlotWidth = 60;
  const width = type === "bar" ? Math.max(600, data.length * minSlotWidth) : 600;
  const height = 240;
  const paddingLeft = 50;
  const paddingRight = 30;
  const paddingTop = 30;
  const paddingBottom = type === "bar" ? 56 : 40; // extra room for rotated bar labels

  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  // Find max value for Y scaling
  const allValues = data.flatMap((d) => [d.baseline, d.current, ...(d.history || [])]);
  const maxValue = Math.max(...allValues, 10) * 1.15; // 15% padding on top

  // Helper to calculate coordinates
  const getX = (index, total) => {
    return paddingLeft + (index / (total - 1 || 1)) * chartWidth;
  };

  const getY = (value) => {
    return height - paddingBottom - (value / maxValue) * chartHeight;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-[2rem] p-6 md:p-8 shadow-sm">
      {title && (
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider font-sans">
            {title}
          </h4>
          <div className="flex items-center gap-4 text-[11px] font-bold font-sans">
            <div className="flex items-center gap-1.5 text-slate-400 uppercase tracking-wider">
              <span className="w-3 h-3 rounded-xs bg-slate-200 border border-slate-300"></span>
              Baseline
            </div>
            <div className="flex items-center gap-1.5 text-brand-blue uppercase tracking-wider">
              <span className="w-3 h-3 rounded-xs bg-brand-blue"></span>
              Current Demand
            </div>
          </div>
        </div>
      )}

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: `${width}px`, minWidth: "100%" }}
          className="h-auto overflow-visible select-none font-sans"
        >
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
            const val = Math.round(maxValue * ratio);
            const y = getY(val);
            return (
              <g key={i} className="opacity-40">
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={width - paddingRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="text-[10px] font-mono fill-slate-400 font-medium"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Bar Chart Mode */}
          {type === "bar" && (
            <g>
              {data.map((d, index) => {
                const totalBars = data.length;
                const sectionWidth = chartWidth / totalBars;
                const barSpacing = sectionWidth * 0.25;
                const barWidth = (sectionWidth - barSpacing) / 2;

                // Center of this data slot on X axis
                const slotCenterX = paddingLeft + index * sectionWidth + sectionWidth / 2;

                const baselineX = slotCenterX - barWidth - 1;
                const currentX = slotCenterX + 1;

                const baselineY = getY(d.baseline);
                const currentY = getY(d.current);
                const zeroY = getY(0);

                const isHovered = hoveredIndex === index;

                return (
                  <g
                    key={index}
                    onMouseEnter={() => setHoveredIndex(index)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="transition-all duration-200"
                  >
                    {/* Baseline Bar */}
                    <rect
                      x={baselineX}
                      y={baselineY}
                      width={barWidth}
                      height={Math.max(zeroY - baselineY, 1)}
                      className="fill-slate-200 hover:fill-slate-300 transition-colors duration-150 rounded-xs"
                      rx="2"
                    />

                    {/* Current Demand Bar */}
                    <rect
                      x={currentX}
                      y={currentY}
                      width={barWidth}
                      height={Math.max(zeroY - currentY, 1)}
                      className="fill-brand-blue hover:fill-brand-blue/90 transition-colors duration-150 rounded-xs"
                      rx="2"
                    />

                    {/* Label at bottom — rotated so labels never collide regardless of count */}
                    <text
                      x={slotCenterX}
                      y={height - paddingBottom + 14}
                      textAnchor="end"
                      transform={`rotate(-40 ${slotCenterX} ${height - paddingBottom + 14})`}
                      className="text-[10px] font-semibold fill-slate-500 capitalize"
                    >
                      {d.label}
                    </text>

                    {/* Interactive Tooltip Overlay */}
                    {isHovered && (
                      <g className="pointer-events-none">
                        <rect
                          x={slotCenterX - 60}
                          y={Math.min(baselineY, currentY) - 50}
                          width="120"
                          height="42"
                          rx="6"
                          className="fill-slate-900 filter drop-shadow-md opacity-90"
                        />
                        <text
                          x={slotCenterX}
                          y={Math.min(baselineY, currentY) - 34}
                          textAnchor="middle"
                          className="text-[10px] font-semibold fill-white"
                        >
                          {d.label.toUpperCase()}
                        </text>
                        <text
                          x={slotCenterX}
                          y={Math.min(baselineY, currentY) - 20}
                          textAnchor="middle"
                          className="text-[9px] font-mono fill-slate-300"
                        >
                          Base: {d.baseline} | Cur: {d.current}
                        </text>
                        <line
                          x1={slotCenterX}
                          y1={Math.min(baselineY, currentY) - 8}
                          x2={slotCenterX}
                          y2={Math.min(baselineY, currentY)}
                          stroke="#0F172A"
                          strokeWidth="1.5"
                        />
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* Line Chart Mode (Historical Velocity Curve) */}
          {type === "line" && (() => {
            const points = data[0]?.history || [];
            if (points.length === 0) return null;
            // Callers pass real labels alongside history; fall back to relative
            // hour offsets (series are hourly buckets ending now) — never
            // fabricated wall-clock times.
            const labels =
              data[0]?.labels ||
              points.map((_, i) => (i === points.length - 1 ? "Now" : `-${points.length - 1 - i}h`));
            
            // Build line paths
            let pathD = "";
            let areaD = `M ${getX(0, points.length)} ${getY(0)}`;
            
            points.forEach((val, index) => {
              const x = getX(index, points.length);
              const y = getY(val);
              if (index === 0) {
                pathD += `M ${x} ${y}`;
              } else {
                // Smooth curve cubic beziers
                const prevX = getX(index - 1, points.length);
                const prevY = getY(points[index - 1]);
                const cpX1 = prevX + (x - prevX) / 2;
                const cpY1 = prevY;
                const cpX2 = prevX + (x - prevX) / 2;
                const cpY2 = y;
                pathD += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${x} ${y}`;
              }
              areaD += ` L ${x} ${y}`;
            });
            
            areaD += ` L ${getX(points.length - 1, points.length)} ${getY(0)} Z`;

            // Peak spike detection index
            const peakIndex = points.indexOf(Math.max(...points));
            const peakX = getX(peakIndex, points.length);
            const peakY = getY(points[peakIndex]);

            return (
              <g>
                {/* Gradient Definition */}
                <defs>
                  <linearGradient id="chart-area-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-brand-blue)" stopOpacity="0.2" />
                    <stop offset="100%" stopColor="var(--color-brand-blue)" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Filled Area */}
                <path d={areaD} fill="url(#chart-area-grad)" />

                {/* Stroke Line */}
                <path d={pathD} fill="none" stroke="var(--color-brand-blue)" strokeWidth="2.5" strokeLinecap="round" />

                {/* Data Points */}
                {points.map((val, index) => {
                  const x = getX(index, points.length);
                  const y = getY(val);
                  const isHovered = hoveredIndex === index;

                  return (
                    <g key={index} onMouseEnter={() => setHoveredIndex(index)} onMouseLeave={() => setHoveredIndex(null)}>
                      <circle
                        cx={x}
                        cy={y}
                        r={isHovered ? 6 : 4}
                        className="fill-white stroke-brand-blue stroke-2 cursor-pointer transition-all duration-150"
                      />
                      
                      {/* Label on bottom */}
                      <text
                        x={x}
                        y={height - paddingBottom + 18}
                        textAnchor="middle"
                        className="text-[9px] font-semibold fill-slate-400"
                      >
                        {labels[index] || ""}
                      </text>

                      {/* Tooltip on hover */}
                      {isHovered && (
                        <g className="pointer-events-none">
                          <rect
                            x={x - 40}
                            y={y - 35}
                            width="80"
                            height="25"
                            rx="4"
                            className="fill-slate-900 filter drop-shadow-sm opacity-90"
                          />
                          <text
                            x={x}
                            y={y - 18}
                            textAnchor="middle"
                            className="text-[9px] font-mono font-bold fill-white"
                          >
                            Demand: {val}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Surge Spike Indicator Annotation — only when there is an actual peak */}
                {points[peakIndex] > 0 && (
                  <g className="pointer-events-none">
                    {/* Pulse Ring */}
                    <circle cx={peakX} cy={peakY} r="12" fill="none" stroke="#EF4444" strokeWidth="1.5" className="animate-ping opacity-65" />
                    <circle cx={peakX} cy={peakY} r="5" fill="#EF4444" />

                    {/* Annotation Card */}
                    <path d={`M ${peakX} ${peakY - 10} L ${peakX} ${peakY - 25}`} stroke="#EF4444" strokeWidth="1.5" strokeDasharray="2 2" />
                    <rect x={peakX - 50} y={peakY - 55} width="100" height="30" rx="4" fill="#FEF2F2" stroke="#FCA5A5" strokeWidth="1" />
                    <text x={peakX} y={peakY - 43} textAnchor="middle" className="text-[9px] font-bold fill-rose-600 font-sans uppercase">
                      ⚡ Peak Demand
                    </text>
                    <text x={peakX} y={peakY - 33} textAnchor="middle" className="text-[8px] font-mono font-semibold fill-rose-500">
                      {points[peakIndex]} units/hr
                    </text>
                  </g>
                )}
              </g>
            );
          })()}
        </svg>
      </div>
    </div>
  );
};
export default DemandChart;
