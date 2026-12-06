"use client";
import { motion } from "motion/react";
import { cn } from "@/components/ui/cn";
import { grams } from "@/lib/format";

const TINT: Record<string, { bg: string; fg: string }> = {
  protein_g: { bg: "var(--protein-tint)", fg: "var(--protein)" },
  carbs_g: { bg: "var(--carbs-tint)", fg: "var(--carbs)" },
  fat_g: { bg: "var(--fat-tint)", fg: "var(--fat)" },
  fiber_g: { bg: "var(--fiber-tint)", fg: "var(--fiber)" },
};

/** Pastel macro tile: eaten / target, solid bar for eaten and hatched for still-planned. */
export function MacroTile({ k, label, consumed, upcoming = 0, target, className }: {
  k: keyof typeof TINT | string; label: string; consumed: number; upcoming?: number; target?: number | null; className?: string;
}) {
  const tint = TINT[k] ?? TINT.protein_g;
  const scale = Math.max(target ?? 0, consumed + upcoming, 1);
  const eatenW = Math.min(100, (consumed / scale) * 100);
  const planW = Math.min(100 - eatenW, (upcoming / scale) * 100);
  const left = target != null ? target - consumed : null;
  const ease = [0.23, 1, 0.32, 1] as const;
  return (
    <div className={cn("rounded-[var(--radius-lg)] p-4 flex flex-col gap-3 min-w-0", className)} style={{ background: tint.bg }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-bold text-ink-2">{label}</span>
        <span className="size-2.5 rounded-full" style={{ background: tint.fg }} />
      </div>
      <div className="flex items-baseline gap-1 min-w-0">
        <span className="display text-[30px] leading-none font-light">{grams(consumed, 0)}</span>
        {target != null && <span className="text-[12.5px] text-ink-3 num font-semibold truncate">/ {grams(target, 0)} g</span>}
      </div>
      <div className="relative h-1.5 rounded-full bg-[color-mix(in_oklch,var(--ink)_8%,transparent)] overflow-hidden">
        <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: tint.fg }} initial={{ width: 0 }} animate={{ width: `${eatenW}%` }} transition={{ duration: 0.8, ease }} />
        <motion.div className="absolute inset-y-0 hatch" style={{ color: tint.fg }} initial={false} animate={{ left: `${eatenW}%`, width: `${planW}%` }} transition={{ duration: 0.8, ease }} />
      </div>
      <span className="text-[11.5px] text-ink-3 num font-medium">
        {left == null ? `${grams(upcoming, 0)} g still planned` : left >= 0 ? `${grams(left, 0)} g left` : `${grams(-left, 0)} g over`}
      </span>
    </div>
  );
}
