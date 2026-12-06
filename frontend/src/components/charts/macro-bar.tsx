"use client";
import { motion } from "motion/react";
import { grams } from "@/lib/format";
import { cn } from "@/components/ui/cn";

/** Solid = eaten, hatched = still planned, tick = target. */
export function MacroBar({
  label, color, consumed, upcoming = 0, target, unit = "g", compact,
}: { label: string; color: string; consumed: number; upcoming?: number; target: number | null | undefined; unit?: string; compact?: boolean }) {
  const scale = Math.max(target ?? 0, consumed + upcoming, 1) * 1.08;
  const eatenW = (consumed / scale) * 100;
  const planW = (upcoming / scale) * 100;
  const tickL = target ? (target / scale) * 100 : null;
  const left = target != null ? target - consumed : null;
  const ease = [0.23, 1, 0.32, 1] as const;
  return (
    <div className={cn("min-w-0", compact ? "space-y-1" : "space-y-1.5")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
          <span className="size-2.5 rounded-full" style={{ background: color }} />
          {label}
        </span>
        <span className="num text-[13px] font-bold text-ink">
          {grams(consumed, 0)}
          {target != null && <span className="text-ink-3"> / {grams(target, 0)}{unit}</span>}
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-surface-3 overflow-hidden">
        <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: color }}
          initial={{ width: 0 }} animate={{ width: `${eatenW}%` }} transition={{ duration: 0.7, ease }} />
        <motion.div className="absolute inset-y-0 hatch" style={{ color }}
          initial={false} animate={{ left: `${eatenW}%`, width: `${planW}%` }} transition={{ duration: 0.7, ease }} />
        {tickL != null && <div className="absolute inset-y-[-2px] w-[2px] bg-ink/70 rounded-full" style={{ left: `calc(${tickL}% - 1px)` }} />}
      </div>
      {!compact && left != null && (
        <p className="text-[11px] text-ink-3 num">{left >= 0 ? `${grams(left, 0)}${unit} left` : `${grams(-left, 0)}${unit} over`}</p>
      )}
    </div>
  );
}

/** Stacked energy split (P/C/F) for a food or meal. */
export function MacroSplit({ protein, carbs, fat, className }: { protein: number; carbs: number; fat: number; className?: string }) {
  const p = protein * 4, c = carbs * 4, f = fat * 9;
  const tot = p + c + f || 1;
  return (
    <div className={cn("flex h-1.5 w-full rounded-full overflow-hidden bg-surface-3", className)} aria-hidden>
      <div style={{ width: `${(p / tot) * 100}%`, background: "var(--protein)" }} />
      <div style={{ width: `${(c / tot) * 100}%`, background: "var(--carbs)" }} />
      <div style={{ width: `${(f / tot) * 100}%`, background: "var(--fat)" }} />
    </div>
  );
}

export function MacroInline({ n, className }: { n: { protein_g: number; carbs_g: number; fat_g: number }; className?: string }) {
  return (
    <span className={cn("num text-[12px] text-ink-3 inline-flex flex-wrap gap-x-2.5", className)}>
      <span><MacroName k="protein_g" style={{ color: "var(--protein)" }} /> {grams(n.protein_g)}</span>
      <span><MacroName k="carbs_g" style={{ color: "var(--carbs)" }} /> {grams(n.carbs_g)}</span>
      <span><MacroName k="fat_g" style={{ color: "var(--fat)" }} /> {grams(n.fat_g)}</span>
    </span>
  );
}

const MACRO_NAMES = {
  kcal: ["Calories", "kcal"], protein_g: ["Protein", "P"], carbs_g: ["Carbs", "C"], fat_g: ["Fat", "F"], fiber_g: ["Fibre", "Fb"],
} as const;

/** Full macro name; collapses to its initial on small screens (< 640px). */
export function MacroName({ k, className, style }: { k: keyof typeof MACRO_NAMES; className?: string; style?: React.CSSProperties }) {
  const [full, short] = MACRO_NAMES[k];
  return (
    <span className={className} style={style} title={full}>
      <span className="hidden sm:inline">{full}</span><span className="sm:hidden" aria-hidden>{short}</span><span className="sr-only sm:hidden">{full}</span>
    </span>
  );
}
