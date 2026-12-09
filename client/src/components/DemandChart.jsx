import React, { useState } from "react";

export const DemandChart = ({ type, data, title, action }) => {
  const [hoveredIndex, setHoveredIndex] = useState(null);

  if (!data || data.length === 0) {
    return (
      <div className="card card-p py-12 text-center">
        <p className="text-[13px] font-semibold text-slate-700">No trend data</p>
        <p className="text-[12px] text-slate-500 mt-1">
          Select a fulfillment center, or wait for order activity to accumulate.
        </p>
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
    <div className="card card-p">
      {(title || action) && (
        <div className="card-hd">
          <h4 className="section-title">{title}</h4>
          {action}
        </div>
      )}

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: `${width}px`, minWidth: "100%" }}
          className="h-auto overflow-visible select-none font-sans"
        >
          {/* Bar gradients (reference uses vertical gradient fills) */}
          <defs>
            {/* Flat fills — a solid accent for the live series, a neutral for
                the baseline. Gradients read as decoration here. */}
            <linearGradient id="bar-current" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" />
              <stop offset="100%" stopColor="var(--color-accent)" />
            </linearGradient>
            <linearGradient id="bar-baseline" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E2E8F0" />
              <stop offset="100%" stopColor="#E2E8F0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
            const val = Math.round(maxValue * ratio);
            const y = getY(val);
            return (
              <g key={i}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={width - paddingRight}
                  y2={y}
                  stroke="#EEF1F5"
                  strokeWidth="1"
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
                    {/* Baseline Bar — rounded top, soft neutral fill */}
                    <rect
                      x={baselineX}
                      y={baselineY}
                      width={barWidth}
                      height={Math.max(zeroY - baselineY, 1)}
                      fill="url(#bar-baseline)"
                      rx={Math.min(barWidth / 2, 6)}
                    />

                    {/* Current Demand Bar — rounded top, brand gradient */}
                    <rect
                      x={currentX}
                      y={currentY}
                      width={barWidth}
                      height={Math.max(zeroY - currentY, 1)}
                      fill="url(#bar-current)"
                      rx={Math.min(barWidth / 2, 6)}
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
                          {d.label}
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
                    <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Filled Area */}
                <path d={areaD} fill="url(#chart-area-grad)" />

                {/* Stroke Line */}
                <path d={pathD} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" />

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
                        className="fill-white stroke-accent stroke-2 cursor-pointer transition-all duration-150"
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

                {/* Peak annotation — static marker, no perpetual pulse ring
                    (see DESIGN.md: idle animation on a monitoring surface
                    trains the eye to ignore movement). */}
                {points[peakIndex] > 0 && (
                  <g className="pointer-events-none">
                    <circle cx={peakX} cy={peakY} r="4.5" fill="#EF4444" />
                    <path
                      d={`M ${peakX} ${peakY - 9} L ${peakX} ${peakY - 22}`}
                      stroke="#FCA5A5"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <text x={peakX} y={peakY - 28} textAnchor="middle" className="text-[10px] fill-slate-500">
                      Peak
                    </text>
                    <text x={peakX} y={peakY - 40} textAnchor="middle" className="text-[11px] font-mono fill-slate-700">
                      {points[peakIndex]}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}
        </svg>
      </div>

      {/* Legend chips below the plot (reference layout) */}
      {type === "bar" && (
        <div className="flex flex-wrap items-center justify-center gap-5 mt-4 pt-4 border-t border-slate-100">
          <span className="flex items-center gap-2 text-[12px] text-slate-500">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-300" aria-hidden="true" />
            Baseline
          </span>
          <span className="flex items-center gap-2 text-[12px] text-slate-500">
            <span className="w-2.5 h-2.5 rounded-full bg-accent" aria-hidden="true" />
            Current demand
          </span>
        </div>
      )}
    </div>
  );
};
export default DemandChart;
