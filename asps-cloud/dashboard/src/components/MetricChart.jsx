import { useState } from "react";
import { formatDate } from "../utils/format";

export default function MetricChart({ title, data, readValue, color, suffix, formatter }) {
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const chartPoints = data
    .map((item) => ({ item, value: readValue(item) }))
    .filter(({ value }) => value != null && value !== "")
    .map(({ item, value }) => ({ item, value: Number(value) }))
    .filter(({ value }) => Number.isFinite(value));
  const points = chartPoints.map(({ value }) => value);
  let path = "";
  let area = "";
  let coordinates = [];

  if (points.length) {
    const min = Math.min(0, ...points);
    const max = Math.max(...points);
    const range = max - min || 1;
    coordinates = points.map((value, index) => {
      const x = points.length === 1 ? 50 : (index / (points.length - 1)) * 100;
      const y = 44 - ((value - min) / range) * 36;
      return [x, y];
    });
    path = coordinates.map(([x, y], index) => `${index ? "L" : "M"}${x},${y}`).join(" ");
    area = `${path} L100,48 L0,48 Z`;
  }

  const latest = points.at(-1);
  const hoveredPoint = hoveredIndex === null ? null : chartPoints[hoveredIndex];
  const hoveredCoordinates = hoveredIndex === null ? null : coordinates[hoveredIndex];
  const tooltipPosition = hoveredCoordinates
    ? Math.min(85, Math.max(15, hoveredCoordinates[0]))
    : null;
  const handlePointerMove = (event) => {
    if (points.length === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    setHoveredIndex(Math.round(ratio * (points.length - 1)));
  };

  return (
    <article className="min-w-0 rounded-lg border border-[#edf0f5] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10px] text-[#768196]">{title}</span>
        <strong className="whitespace-nowrap text-[11px] text-[#36445c]">
          {latest === undefined ? "—" : formatter(latest)}{latest === undefined ? "" : suffix}
        </strong>
      </div>
      <div className="relative mt-2 h-[86px] cursor-crosshair" onPointerMove={handlePointerMove} onPointerLeave={() => setHoveredIndex(null)}>
        <svg className="h-full w-full overflow-visible" viewBox="0 0 100 48" preserveAspectRatio="none" role="img" aria-label={`${title}: ${points.length} точек`}>
          {[12, 24, 36].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="#edf0f5" strokeDasharray="1.5 2" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
          ))}
          {points.length > 0 && (
            <>
              <path d={area} fill={color} fillOpacity="0.08" />
              <path d={path} fill="none" stroke={color} strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
              {hoveredCoordinates && (
                <>
                  <line
                    x1={hoveredCoordinates[0]}
                    x2={hoveredCoordinates[0]}
                    y1="4"
                    y2="47"
                    stroke="#8d98aa"
                    strokeDasharray="1.5 1.5"
                    strokeWidth="0.7"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx={hoveredCoordinates[0]}
                    cy={hoveredCoordinates[1]}
                    r="3"
                    fill="#fff"
                    stroke={color}
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
              <circle
                cx={points.length === 1 ? 50 : 100}
                cy={44 - ((points.at(-1) - Math.min(0, ...points)) / (Math.max(...points) - Math.min(0, ...points) || 1)) * 36}
                r="1.6"
                fill={color}
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
        {hoveredPoint && (
          <div className="pointer-events-none absolute top-1 z-10 grid min-w-24 -translate-x-1/2 gap-0.5 rounded-md border border-[#34445f] bg-[#172033] px-2 py-1 text-white shadow-lg" style={{ left: `${tooltipPosition}%` }} role="tooltip">
            <strong className="text-[10px]">{formatter(hoveredPoint.value)}{suffix}</strong>
            <time className="whitespace-nowrap text-[9px] text-[#bec8d8]">{formatDate(hoveredPoint.item.created_at)}</time>
          </div>
        )}
        {points.length === 0 && <span className="absolute inset-0 grid place-items-center text-[10px] text-[#a3acb9]">Пока нет истории</span>}
      </div>
      <div className="flex justify-between gap-2 text-[9px] text-[#a1aab8]">
        <span>{data.length ? formatDate(data[0].created_at) : "—"}</span>
        <span>{data.length ? formatDate(data.at(-1).created_at) : "—"}</span>
      </div>
    </article>
  );
}
