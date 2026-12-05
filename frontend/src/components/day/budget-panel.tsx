"use client";

import { SlidersHorizontal } from "lucide-react";
import { BudgetBar } from "@/components/budget/budget-bar";
import { Legend } from "@/components/shell/auth-aside";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { fmt, NUTRIENTS } from "@/lib/format";
import type { DayOverview } from "@/lib/types";

export function projectionText(day: DayOverview): { text: string; tone: "ok" | "over" | "under" | "none" } {
  if (!day.target) return { text: "Set a target in Settings to see what's left.", tone: "none" };
  const diff = day.projected.energy_kcal - day.target.energy_kcal;
  const pct = Math.abs(diff) / day.target.energy_kcal;
  const plannedLeft = day.planned_remaining.energy_kcal > 0.5;
  const prefix = plannedLeft ? "With the rest of today's plan you'd land" : "You're";
  if (day.consumed.energy_kcal > day.target.energy_kcal) return { text: `${fmt(day.consumed.energy_kcal - day.target.energy_kcal)} kcal past today's target. That's fine — tomorrow starts fresh.`, tone: "over" };
  if (pct <= 0.05) return { text: `${prefix} right around your target.`, tone: "ok" };
  if (diff > 0) return { text: `${prefix} about ${fmt(diff)} kcal over.`, tone: "over" };
  return { text: `${prefix} about ${fmt(-diff)} kcal under.`, tone: "under" };
}

export function BudgetPanel({ day, onAdjust, compact }: { day: DayOverview; onAdjust: () => void; compact?: boolean }) {
  const proj = projectionText(day);
  const keys = compact ? NUTRIENTS.slice(0, 4) : NUTRIENTS;
  const canAdjust = !!day.target && day.plan.meals.some((m) => m.status === "planned" && m.items.some((i) => !i.deleted));
  return (
    <section aria-labelledby="budget-title" className={cn("rounded-panel border border-line bg-surface", compact ? "p-4" : "p-5")}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="budget-title" className="text-sm font-bold">
          Today&apos;s budget
        </h2>
        <Legend />
      </div>
      <div className={cn("mt-4", compact ? "grid grid-cols-1 gap-4" : "space-y-5")}>
        {keys.map((n, i) => (
          <BudgetBar
            key={n.key}
            nutrientKey={n.key}
            label={n.label}
            unit={n.unit}
            color={n.color}
            consumed={day.consumed[n.key]}
            planned={day.planned_remaining[n.key]}
            target={day.target ? (day.target as Record<string, number>)[n.key] ?? null : null}
            size={i === 0 ? "lg" : "md"}
            delay={0.05 + i * 0.05}
          />
        ))}
      </div>
      <div className={cn("mt-5 flex flex-col gap-3 border-t border-line pt-4", compact && "sm:flex-row sm:items-center sm:justify-between")}>
        <p className={cn("text-xs", proj.tone === "over" ? "text-over" : "text-muted")}>{proj.text}</p>
        {canAdjust ? (
          <Button size="sm" variant="secondary" icon={<SlidersHorizontal className="size-3.5" />} onClick={onAdjust} className="self-start">
            Adjust rest of day
          </Button>
        ) : null}
      </div>
    </section>
  );
}
