"use client";
import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/components/ui/cn";
import { niceDate, parseISO } from "@/lib/dates";
import { grams, kcal } from "@/lib/format";
import type { DaySummary } from "@/lib/types";
import { MacroName } from "@/components/charts/macro-bar";

/** Daily energy vs target. Bars are actual intake; the tick is that day's target. Click to inspect a day. */
export function CalorieBars({ days, start, end, onSelect, today }: { days: DaySummary[]; start: string; end: string; onSelect: (d: string) => void; today: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const all: string[] = [];
  for (let d = parseISO(start); d <= parseISO(end); d.setDate(d.getDate() + 1)) {
    all.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  const max = Math.max(1, ...days.map((d) => Math.max(d.consumed.kcal, d.target?.kcal ?? 0))) * 1.08;
  const h = hover ? byDate.get(hover) : null;
  return (
    <div className="relative">
      <div className="flex items-end gap-[3px] h-[180px]" onPointerLeave={() => setHover(null)}>
        {all.map((date, i) => {
          const d = byDate.get(date);
          const v = d?.log_count ? d.consumed.kcal : 0;
          const tgt = d?.target?.kcal;
          const over = tgt && v > tgt * 1.1;
          return (
            <button key={date} aria-label={`${niceDate(date)}: ${kcal(v)} kcal`} onPointerEnter={() => setHover(date)} onFocus={() => setHover(date)} onClick={() => onSelect(date)}
              className="relative flex-1 h-full flex items-end group min-w-[3px] cursor-pointer">
              <span className={cn("absolute inset-x-0 bottom-0 top-0 rounded-[3px] transition-colors", hover === date ? "bg-surface-2" : "")} />
              {v > 0 ? (
                <motion.span initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.5, delay: i * 0.008, ease: [0.23, 1, 0.32, 1] }}
                  style={{ height: `${(v / max) * 100}%`, transformOrigin: "bottom" }}
                  className={cn("relative w-full rounded-t-[3px]", over ? "bg-[color-mix(in_oklch,var(--warn)_80%,var(--accent))]" : "bg-accent", d?.day_type === "gym" ? "" : "opacity-80")} />
              ) : (
                <span className="relative w-full h-[3px] rounded-full bg-line" />
              )}
              {tgt && <span className="absolute inset-x-[-1px] h-[2px] bg-ink/60 rounded-full" style={{ bottom: `${(tgt / max) * 100}%` }} />}
              {date === today && <span className="absolute -bottom-3 left-1/2 -translate-x-1/2 size-1 rounded-full bg-ink" />}
            </button>
          );
        })}
      </div>
      <div className="flex justify-between mt-4 text-[11px] text-ink-3">
        <span>{niceDate(start)}</span><span>{niceDate(end, today)}</span>
      </div>
      {h && (
        <div className="pointer-events-none absolute -top-2 right-0 rounded-[8px] bg-ink text-on-ink px-3 py-2 text-[12px] shadow-[var(--shadow-2)]">
          <div className="font-medium">{niceDate(h.date, today)} · {h.day_type === "gym" ? "gym" : "rest"}</div>
          <div className="num opacity-80">{kcal(h.consumed.kcal)}{h.target ? ` / ${kcal(h.target.kcal)}` : ""} kcal · <MacroName k="protein_g" /> {grams(h.consumed.protein_g, 0)} g</div>
        </div>
      )}
    </div>
  );
}
