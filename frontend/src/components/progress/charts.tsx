"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { useWidth } from "@/hooks/use-width";
import { cn } from "@/lib/cn";
import { fmt, parseISODate, shortDate } from "@/lib/format";
import type { DaySnapshot } from "@/lib/types";

/* Shared chart anatomy: one y-axis, recessive grid, thin marks, a hover tooltip on every mark. */

function niceTicks(min: number, max: number, count = 4) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
  return { lo, hi, ticks };
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(x, 80), width - 80);
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[10px] border border-line bg-surface px-3 py-2 text-xs shadow-float"
      style={{ left, top: y - 10 }}
    >
      {children}
    </div>
  );
}

export function EnergyChart({ days, onPick }: { days: DaySnapshot[]; onPick?: (date: string) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 220;
  const pad = { l: 44, r: 8, t: 12, b: 26 };
  const max = Math.max(1, ...days.map((d) => Math.max(d.consumed.energy_kcal, d.target?.energy_kcal ?? 0)));
  const { hi, ticks } = niceTicks(0, max * 1.05);
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const slot = days.length ? iw / days.length : 0;
  const bw = Math.max(2, Math.min(28, slot - 2)); // ≥2px gap between bars
  const y = (v: number) => pad.t + ih - (v / hi) * ih;
  const labelEvery = Math.ceil(days.length / Math.max(1, Math.floor(iw / 44)));
  const h = hover !== null ? days[hover] : null;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      {width > 0 ? (
        <svg width={width} height={H} role="img" aria-label="Daily energy eaten compared with target">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
              <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--muted)] text-[11px] tabular-nums">
                {fmt(t)}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const cx = pad.l + slot * i + slot / 2;
            const v = d.consumed.energy_kcal;
            const t = d.target?.energy_kcal;
            const over = t && v > t * 1.05;
            const bh = Math.max(0, y(0) - y(v));
            return (
              <g key={d.date} opacity={hover === null || hover === i ? 1 : 0.45} className="transition-opacity">
                <motion.rect
                  x={cx - bw / 2}
                  width={bw}
                  rx={Math.min(4, bw / 2)}
                  initial={{ y: y(0), height: 0 }}
                  animate={{ y: y(v), height: bh }}
                  transition={{ type: "spring", stiffness: 220, damping: 30, delay: i * 0.008 }}
                  fill={over ? "var(--over)" : "var(--ink)"}
                  fillOpacity={d.entry_count ? 0.9 : 0}
                />
                {t ? <line x1={cx - bw / 2 - 2} x2={cx + bw / 2 + 2} y1={y(t)} y2={y(t)} stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" /> : null}
                {d.day_type === "gym" ? <circle cx={cx} cy={H - 6} r={2.5} fill="var(--accent)" /> : null}
                {i % labelEvery === 0 ? (
                  <text x={cx} y={H - 12} textAnchor="middle" className="fill-[var(--muted)] text-[11px]">
                    {days.length <= 7 ? parseISODate(d.date).toLocaleDateString(undefined, { weekday: "short" }) : shortDate(d.date)}
                  </text>
                ) : null}
                {/* hit target larger than the mark */}
                <rect
                  x={pad.l + slot * i}
                  y={pad.t}
                  width={slot}
                  height={ih + pad.b}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onClick={() => onPick?.(d.date)}
                  tabIndex={0}
                  role="button"
                  aria-label={`${shortDate(d.date)}: ${fmt(v)} kcal${t ? ` of ${fmt(t)}` : ""}`}
                  className="cursor-pointer outline-none"
                />
              </g>
            );
          })}
        </svg>
      ) : (
        <div style={{ height: H }} />
      )}
      {h && hover !== null ? (
        <Tooltip x={pad.l + slot * hover + slot / 2} y={y(Math.max(h.consumed.energy_kcal, h.target?.energy_kcal ?? 0))} width={width}>
          <p className="font-semibold">
            {shortDate(h.date)} · {h.day_type === "gym" ? "Gym day" : "Rest day"}
          </p>
          <p className="tnum mt-0.5 text-muted">
            <span className="font-semibold text-ink">{fmt(h.consumed.energy_kcal)}</span>
            {h.target ? ` / ${fmt(h.target.energy_kcal)} kcal` : " kcal"} · {fmt(h.consumed.protein_g)} g protein
          </p>
          {!h.entry_count ? <p className="text-faint">Nothing logged</p> : null}
        </Tooltip>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-4 text-2xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2 rounded-[2px] bg-ink" /> Eaten
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-accent" /> Target
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-accent" /> Gym day
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2 rounded-[2px] bg-over" /> 5%+ over target
        </span>
      </div>
    </div>
  );
}

export function WeightChart({ entries, trend, unit, toDisplay }: { entries: { date: string; weight_kg: number }[]; trend: { date: string; trend_kg: number }[]; unit: string; toDisplay: (kg: number) => number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 220;
  const pad = { l: 44, r: 12, t: 14, b: 26 };
  if (!entries.length) return null;
  const vals = [...entries.map((e) => toDisplay(e.weight_kg)), ...trend.map((t) => toDisplay(t.trend_kg))];
  const { lo, hi, ticks } = niceTicks(Math.min(...vals) - 0.3, Math.max(...vals) + 0.3, 4);
  const t0 = parseISODate(entries[0].date).getTime();
  const t1 = Math.max(t0 + 86400000, parseISODate(entries[entries.length - 1].date).getTime());
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const x = (d: string) => pad.l + ((parseISODate(d).getTime() - t0) / (t1 - t0)) * iw;
  const y = (v: number) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const path = trend.map((t, i) => `${i ? "L" : "M"}${x(t.date).toFixed(1)},${y(toDisplay(t.trend_kg)).toFixed(1)}`).join("");
  const h = hover !== null ? entries[hover] : null;
  const ht = h ? trend.find((t) => t.date === h.date) : null;

  return (
    <div
      ref={ref}
      className="relative"
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        let best = 0;
        entries.forEach((en, i) => {
          if (Math.abs(x(en.date) - mx) < Math.abs(x(entries[best].date) - mx)) best = i;
        });
        setHover(best);
      }}
    >
      {width > 0 ? (
        <svg width={width} height={H} role="img" aria-label="Weight over time with smoothed trend">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
              <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--muted)] text-[11px] tabular-nums">
                {fmt(t, 1)}
              </text>
            </g>
          ))}
          {h ? <line x1={x(h.date)} x2={x(h.date)} y1={pad.t} y2={pad.t + ih} stroke="var(--line-strong)" strokeDasharray="3 3" /> : null}
          {trend.length > 1 ? (
            <motion.path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
          ) : null}
          {entries.map((e, i) => (
            <circle key={e.date} cx={x(e.date)} cy={y(toDisplay(e.weight_kg))} r={hover === i ? 5 : 4} fill="var(--protein)" stroke="var(--surface)" strokeWidth={2} />
          ))}
          <text x={pad.l} y={H - 8} className="fill-[var(--muted)] text-[11px]">
            {shortDate(entries[0].date)}
          </text>
          <text x={width - pad.r} y={H - 8} textAnchor="end" className="fill-[var(--muted)] text-[11px]">
            {shortDate(entries[entries.length - 1].date)}
          </text>
        </svg>
      ) : (
        <div style={{ height: H }} />
      )}
      {h ? (
        <Tooltip x={x(h.date)} y={y(toDisplay(h.weight_kg))} width={width}>
          <p className="font-semibold">{shortDate(h.date)}</p>
          <p className="tnum text-muted">
            Weighed <span className="font-semibold text-ink">{fmt(toDisplay(h.weight_kg), 1)} {unit}</span>
            {ht ? ` · trend ${fmt(toDisplay(ht.trend_kg), 1)}` : ""}
          </p>
        </Tooltip>
      ) : null}
      <div className="mt-2 flex gap-4 text-2xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-protein" /> Weigh-in
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-accent" /> Trend (smoothed)
        </span>
      </div>
    </div>
  );
}

export function StatTile({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub?: React.ReactNode; tone?: "over" | "good" }) {
  return (
    <div className="rounded-block border border-line bg-surface px-4 py-3.5">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={cn("tnum mt-1 text-xl font-extrabold tracking-tight", tone === "over" && "text-over")}>
        {value}
        {unit ? <span className="ml-1 text-sm font-semibold text-muted">{unit}</span> : null}
      </p>
      {sub ? <p className="mt-0.5 text-2xs text-muted">{sub}</p> : null}
    </div>
  );
}
