"use client";
import { motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { shortDate } from "@/lib/dates";
import type { WeightEntry } from "@/lib/types";

/** Daily weigh-ins as dots, 7-day trend as the line people should actually read, target as a reference rule. */
export function WeightChart({ entries, target, height = 240 }: { entries: WeightEntry[]; target: number | null; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = height, P = { l: 40, r: 12, t: 16, b: 26 };
  const data = useMemo(() => {
    if (!entries.length) return null;
    const t0 = new Date(entries[0].date).getTime();
    const t1 = new Date(entries[entries.length - 1].date).getTime();
    const vals = entries.flatMap((e) => [e.weight_kg, e.trend_kg]).concat(target ? [target] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max(0.6, (hi - lo) * 0.15);
    lo -= pad; hi += pad;
    const x = (d: string) => P.l + (t1 === t0 ? (W - P.l - P.r) / 2 : ((new Date(d).getTime() - t0) / (t1 - t0)) * (W - P.l - P.r));
    const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
    const ticks = Array.from({ length: 4 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 4);
    const path = entries.map((e, i) => `${i ? "L" : "M"}${x(e.date).toFixed(1)},${y(e.trend_kg).toFixed(1)}`).join(" ");
    return { x, y, ticks, path };
  }, [entries, target, H]);
  if (!data) return null;

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0, bd = Infinity;
    entries.forEach((en, i) => { const d = Math.abs(data.x(en.date) - px); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };
  const h = hover != null ? entries[hover] : null;

  return (
    <div ref={ref} className="relative select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Weight trend chart">
        {data.ticks.map((tk) => (
          <g key={tk}>
            <line x1={P.l} x2={W - P.r} y1={data.y(tk)} y2={data.y(tk)} stroke="var(--line)" />
            <text x={P.l - 8} y={data.y(tk)} dy="0.32em" textAnchor="end" className="num" fontSize="11" fill="var(--ink-3)">{tk.toFixed(1)}</text>
          </g>
        ))}
        {target && (
          <g>
            <line x1={P.l} x2={W - P.r} y1={data.y(target)} y2={data.y(target)} stroke="var(--accent)" strokeDasharray="4 4" strokeOpacity="0.7" />
            <text x={W - P.r} y={data.y(target) - 6} textAnchor="end" fontSize="11" fill="var(--accent-strong)">Target {target} kg</text>
          </g>
        )}
        {entries.map((e) => <circle key={e.id} cx={data.x(e.date)} cy={data.y(e.weight_kg)} r="2.5" fill="var(--ink-3)" fillOpacity="0.55" />)}
        <motion.path d={data.path} fill="none" stroke="var(--ink)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }} />
        {h && (
          <g>
            <line x1={data.x(h.date)} x2={data.x(h.date)} y1={P.t} y2={H - P.b} stroke="var(--line-strong)" />
            <circle cx={data.x(h.date)} cy={data.y(h.trend_kg)} r="4.5" fill="var(--surface)" stroke="var(--ink)" strokeWidth="2" />
          </g>
        )}
        {[entries[0], entries[entries.length - 1]].map((e, i) => (
          <text key={i} x={data.x(e.date)} y={H - 6} textAnchor={i ? "end" : "start"} fontSize="11" fill="var(--ink-3)">{shortDate(e.date)}</text>
        ))}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-2 rounded-[8px] bg-ink text-on-ink px-2.5 py-1.5 text-[12px] shadow-[var(--shadow-2)]"
          style={{ left: `clamp(0px, calc(${(data.x(h.date) / W) * 100}% - 60px), calc(100% - 130px))` }}>
          <div className="num">{h.weight_kg.toFixed(1)} kg <span className="opacity-60">· trend {h.trend_kg.toFixed(1)}</span></div>
          <div className="opacity-60">{shortDate(h.date)}</div>
        </div>
      )}
    </div>
  );
}
