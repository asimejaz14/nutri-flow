"use client";
import { PencilSimple, Target } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { cn } from "@/components/ui/cn";
import { AnimatedNumber } from "@/components/ui/misc";
import { grams, kcal } from "@/lib/format";
import type { Nutrients, TargetSet } from "@/lib/types";

const ROWS = [
  { key: "protein_g", label: "Protein", color: "var(--protein)", tint: "var(--protein-tint)" },
  { key: "carbs_g", label: "Carbs", color: "var(--carbs)", tint: "var(--carbs-tint)" },
  { key: "fat_g", label: "Fat", color: "var(--fat)", tint: "var(--fat-tint)" },
  { key: "fiber_g", label: "Fibre", color: "var(--fiber)", tint: "var(--fiber-tint)" },
] as const;

/**
 * Live budget while building a plan: target − planned, counting down as foods are added.
 * Over-target values flip to "over" in warn colour rather than going negative.
 */
export function PlanBudget({ totals, target, label, onEditTargets }: { totals: Nutrients; target: TargetSet | null | undefined; label: string; onEditTargets: () => void }) {
  const left = target ? target.kcal - totals.kcal : null;
  const over = left != null && left < 0;
  const pct = target ? Math.min(totals.kcal / target.kcal, 1) : 0;
  return (
    <aside aria-label="Plan budget" className="card p-6 flex flex-col gap-5 lg:sticky lg:top-24">
      <div className="flex items-center justify-between gap-2">
        <span className="label-caps">{label}</span>
        <button onClick={onEditTargets} className="pressable inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-surface-2 hover:bg-surface-3 text-[12px] font-bold">
          {target ? <PencilSimple size={13} weight="bold" /> : <Target size={13} weight="bold" />}{target ? "Edit targets" : "Set targets"}
        </button>
      </div>

      {target ? (
        <div>
          <div className="flex items-start gap-2">
            <AnimatedNumber value={Math.abs(left!)} className={cn("display text-[64px] leading-[0.88] font-extralight tracking-[-0.055em]", over && "text-[color-mix(in_oklch,var(--warn)_80%,var(--ink))]")} />
            <span className="pt-1.5 leading-none">
              <span className="display block text-[15px] font-semibold">KCAL</span>
              <span className="label-caps">{over ? "over target" : "left to plan"}</span>
            </span>
          </div>
          <div className="mt-4 h-2.5 rounded-full bg-surface-3 overflow-hidden">
            <motion.div className={cn("h-full rounded-full", over ? "bg-warn" : "bg-ink")} initial={false} animate={{ width: `${pct * 100}%` }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }} />
          </div>
          <p className="mt-2 text-[12px] text-ink-3 num"><span className="text-ink font-bold">{kcal(totals.kcal)}</span> planned of {kcal(target.kcal)} kcal target</p>
        </div>
      ) : (
        <div className="rounded-[var(--radius-md)] bg-accent-soft p-4">
          <p className="text-[14px] font-bold">No daily target yet</p>
          <p className="text-[12.5px] text-ink-2 mt-1 leading-relaxed">Set your calorie and macro targets and this panel counts down what&apos;s left as you add foods.</p>
          <p className="mt-3 num text-[13px]"><span className="font-bold">{kcal(totals.kcal)}</span> kcal planned so far</p>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {ROWS.map((r) => {
          const planned = totals[r.key];
          const t = target?.[r.key];
          const rem = t != null ? t - planned : null;
          const w = t ? Math.min(planned / t, 1) * 100 : 0;
          return (
            <li key={r.key} className="rounded-[14px] px-3.5 py-3" style={{ background: r.tint }}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12.5px] font-bold text-ink-2 flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: r.color }} />{r.label}</span>
                {rem == null ? (
                  <span className="num text-[13px] font-bold">{grams(planned, 0)} g</span>
                ) : (
                  <span className="num text-[13px]">
                    <span className={cn("font-bold", rem < 0 && "text-[color-mix(in_oklch,var(--warn)_70%,var(--ink))]")}>{grams(Math.abs(rem), 0)} g</span>
                    <span className="text-ink-3"> {rem < 0 ? "over" : "left"}</span>
                  </span>
                )}
              </div>
              {t != null && (
                <>
                  <div className="mt-2 h-1.5 rounded-full bg-[color-mix(in_oklch,var(--ink)_8%,transparent)] overflow-hidden">
                    <motion.div className="h-full rounded-full" style={{ background: rem! < 0 ? "var(--warn)" : r.color }} initial={false} animate={{ width: `${w}%` }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }} />
                  </div>
                  <div className="mt-1 text-[11px] text-ink-3 num">{grams(planned, 0)} of {grams(t, 0)} g planned</div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/** Compact version pinned under the header on small screens, so the countdown stays visible while adding foods. */
export function PlanBudgetBar({ totals, target, onEditTargets }: { totals: Nutrients; target: TargetSet | null | undefined; onEditTargets: () => void }) {
  const left = target ? target.kcal - totals.kcal : null;
  return (
    <button onClick={onEditTargets} className="lg:hidden sticky top-[72px] md:top-[136px] z-20 w-full mb-4 flex items-center gap-3 px-4 py-3 rounded-full bg-ink text-on-ink shadow-[var(--shadow-float)] text-left">
      <span className="display text-[22px] font-light leading-none tracking-[-0.03em] num">{left == null ? kcal(totals.kcal) : kcal(Math.abs(left))}</span>
      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-on-ink/60">{left == null ? "kcal planned" : left < 0 ? "kcal over" : "kcal left"}</span>
      {target && (
        <span className="ml-auto flex gap-2.5 num text-[11.5px] font-bold">
          {ROWS.slice(0, 3).map((r) => {
            const rem = target[r.key] - totals[r.key];
            return <span key={r.key} style={{ color: r.color }}>{r.label[0]} {rem < 0 ? "+" : ""}{grams(Math.abs(rem), 0)}</span>;
          })}
        </span>
      )}
    </button>
  );
}
