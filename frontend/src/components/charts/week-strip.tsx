"use client";
import { Check, Minus } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { cn } from "@/components/ui/cn";
import { addDays, parseISO, weekdayIndex } from "@/lib/dates";
import type { DaySummary } from "@/lib/types";

/** Monday→Sunday of the current week: filled = logged and on target, ring = logged, faint = not logged. */
export function WeekStrip({ today, days, selected, onSelect, tone = "light" }: { today: string; days: DaySummary[]; selected?: string; onSelect?: (d: string) => void; tone?: "light" | "ink" }) {
  const monday = addDays(today, -weekdayIndex(today));
  const by = new Map(days.map((d) => [d.date, d]));
  const ink = tone === "ink";
  return (
    <div className="flex items-center justify-between gap-1">
      {Array.from({ length: 7 }, (_, i) => {
        const date = addDays(monday, i);
        const d = by.get(date);
        const logged = !!d?.log_count;
        const future = date > today;
        const isSel = selected === date;
        const label = parseISO(date).toLocaleDateString(undefined, { weekday: "narrow" });
        return (
          <button key={date} type="button" disabled={!onSelect || future} onClick={() => onSelect?.(date)} aria-label={date} aria-pressed={isSel}
            className="flex flex-col items-center gap-1.5 group disabled:cursor-default">
            <span className={cn("text-[11px] font-bold", ink ? "text-on-ink/50" : "text-ink-3", date === today && (ink ? "text-accent" : "text-ink"))}>{label}</span>
            <motion.span whileHover={onSelect && !future ? { scale: 1.06 } : undefined}
              className={cn("relative size-8 rounded-full grid place-items-center transition-colors",
                future ? (ink ? "bg-on-ink/5" : "bg-surface-3/60")
                  : d?.adherent ? "bg-accent text-accent-ink"
                    : logged ? (ink ? "ring-2 ring-accent text-accent" : "ring-2 ring-ink/80 text-ink")
                      : ink ? "bg-on-ink/8 text-on-ink/40" : "bg-surface-3 text-ink-4",
                isSel && "outline-2 outline-offset-2 outline-ink")}>
              {!future && (logged ? <Check size={14} weight="bold" /> : <Minus size={12} weight="bold" />)}
            </motion.span>
          </button>
        );
      })}
    </div>
  );
}
