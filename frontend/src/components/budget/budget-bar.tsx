"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { fmtNutrient } from "@/lib/format";
import { springSoft } from "@/lib/motion";

export interface BudgetBarProps {
  label: string;
  unit: string;
  color: string;
  consumed: number;
  /** still-planned amount from remaining meals */
  planned: number;
  target: number | null;
  nutrientKey: string;
  size?: "lg" | "md";
  delay?: number;
  /** "plan": a template preview — compares the planned total itself with the target. */
  variant?: "day" | "plan";
}

/**
 * The signature element. One track per nutrient:
 *   solid   = eaten · hatched = still planned · empty = headroom to the target tick.
 * Anything past the tick turns the "over" colour.
 */
export function BudgetBar({ label, unit, color, consumed, planned, target, nutrientKey, size = "md", delay = 0, variant = "day" }: BudgetBarProps) {
  const projected = consumed + planned;
  const scale = Math.max(target ?? 0, projected, 1) * (target && projected > target ? 1.04 : 1);
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const tick = target ? target / scale : null;
  const eatenInside = target ? Math.min(consumed, target) : consumed;
  const eatenOver = target ? Math.max(0, consumed - target) : 0;
  const plannedInside = target ? Math.max(0, Math.min(planned, target - consumed)) : planned;
  const plannedOver = Math.max(0, planned - plannedInside);
  const shown = variant === "plan" ? planned : consumed;
  const left = target !== null ? target - shown : null;
  const isOver = left !== null && left < 0;

  return (
    <div className="group" role="group" aria-label={`${label}: ${fmtNutrient(nutrientKey, variant === "plan" ? planned : consumed)} of ${target ? fmtNutrient(nutrientKey, target) : "no"} ${unit} target, ${fmtNutrient(nutrientKey, planned)} ${unit} still planned`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("font-semibold", size === "lg" ? "text-sm" : "text-xs")}>{label}</span>
        <span className={cn("tnum text-right", size === "lg" ? "text-sm" : "text-xs")}>
          <span className="font-bold">{fmtNutrient(nutrientKey, shown)}</span>
          {target ? <span className="text-muted"> / {fmtNutrient(nutrientKey, target)} {unit}</span> : <span className="text-muted"> {unit}</span>}
        </span>
      </div>
      <div className={cn("relative mt-2", size === "lg" ? "h-3" : "h-2")}>
        <div className="absolute inset-0 overflow-hidden rounded-full bg-ink/[0.07]">
          <div className="flex h-full">
            <Seg width={pct(eatenInside)} delay={delay} style={{ background: color }} />
            <Seg width={pct(eatenOver)} delay={delay + 0.05} className="bg-over" />
            <Seg width={pct(plannedInside)} delay={delay + 0.1} className="hatch opacity-45" style={{ color }} />
            <Seg width={pct(plannedOver)} delay={delay + 0.12} className="hatch text-over opacity-60" />
          </div>
        </div>
        {tick !== null ? (
          <span
            aria-hidden
            className="absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 rounded-full bg-ink"
            style={{ left: `${tick * 100}%` }}
          />
        ) : null}
      </div>
      <div className="mt-1.5 flex justify-between gap-2 text-2xs text-muted tnum">
        <span>{variant === "plan" ? (target ? `${Math.round((planned / target) * 100)}% of target` : "") : planned > 0.05 ? `+${fmtNutrient(nutrientKey, planned)} planned` : "Nothing else planned"}</span>
        {left !== null ? (
          <span className={cn(isOver && "font-semibold text-over")}>
            {isOver ? `${fmtNutrient(nutrientKey, -left!)} over` : variant === "plan" ? `${fmtNutrient(nutrientKey, left!)} under` : `${fmtNutrient(nutrientKey, left!)} left`}
          </span>
        ) : (
          <span>No target</span>
        )}
      </div>
    </div>
  );
}

function Seg({ width, delay, className, style }: { width: string; delay: number; className?: string; style?: React.CSSProperties }) {
  return (
    <motion.div
      className={cn("h-full shrink-0", className)}
      style={style}
      initial={{ width: 0 }}
      animate={{ width }}
      transition={{ ...springSoft, delay }}
    />
  );
}
