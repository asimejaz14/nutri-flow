"use client";
import { ArrowRight, Check, ShieldCheck, Sparkle, X } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { grams, kcal, portion, signed } from "@/lib/format";
import { useDayMutation, useSuggestions } from "@/lib/queries";
import { MacroName } from "@/components/charts/macro-bar";

/** Dark insight card: optional adjustments to the remaining planned meals. Nothing changes until accepted. */
export function SuggestionsPanel({ date, hasUpcoming }: { date: string; hasUpcoming: boolean }) {
  const s = useSuggestions(date);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const accept = useDayMutation(date, (adj: { item_id: number; to_quantity: number }[]) =>
    api(`/days/${date}/suggestions/accept`, { method: "POST", json: { adjustments: adj } }), (adj) => `Applied ${adj.length} ${adj.length === 1 ? "change" : "changes"} for today`);

  if (s.isLoading) return <Skeleton className="h-44 !rounded-[var(--radius-lg)]" />;
  const data = s.data;
  if (!data || data.status === "no_plan") return null;
  const key = `${data.status}-${Math.round(data.projected_before.kcal)}`;
  if (dismissed === key) return null;
  const calm = data.status === "on_track";
  if (calm && !hasUpcoming) return null;

  return (
    <motion.section layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} aria-label="Adaptive suggestions"
      className="relative overflow-hidden rounded-[var(--radius-lg)] bg-ink text-on-ink p-5 md:p-6 shadow-[var(--shadow-2)]">
      <div className="flex items-start justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-accent text-accent-ink text-[11px] font-bold tracking-[0.06em] uppercase">
          {calm ? <ShieldCheck size={13} weight="fill" /> : <Sparkle size={13} weight="fill" />} Adaptive
        </span>
        {!calm && (
          <button aria-label="Dismiss for today" onClick={() => setDismissed(key)} className="pressable close-x size-7 grid place-items-center rounded-full text-on-ink/50 hover:text-on-ink hover:bg-on-ink/10">
            <X size={14} weight="bold" />
          </button>
        )}
      </div>
      <h3 className="display text-[22px] font-normal tracking-[-0.03em] mt-4 leading-tight">{data.headline}</h3>
      <p className="text-[13px] text-on-ink/60 mt-1.5 leading-relaxed max-w-[52ch]">{data.detail}</p>
      <AnimatePresence initial={false}>
        {data.adjustments.length > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <ul className="mt-4 flex flex-col gap-1.5">
              {data.adjustments.map((a) => (
                <li key={a.item_id} className="flex items-center gap-3 rounded-[14px] bg-on-ink/[0.06] px-3.5 py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold truncate">{a.name} <span className="text-on-ink/45 font-medium">· {a.meal_name}</span></div>
                    <div className="text-[12px] text-on-ink/55 num flex items-center gap-1.5 flex-wrap">
                      {portion(a.from_quantity, a.unit)} <ArrowRight size={11} weight="bold" /> <span className="text-accent font-bold">{portion(a.to_quantity, a.unit)}</span>
                      <span>· {signed(a.after.kcal - a.before.kcal, kcal)} kcal</span>
                    </div>
                  </div>
                  <button aria-label={`Apply change to ${a.name}`} disabled={accept.isPending}
                    onClick={() => accept.mutate([{ item_id: a.item_id, to_quantity: a.to_quantity }])}
                    className="pressable size-8 rounded-full grid place-items-center bg-on-ink/10 hover:bg-accent hover:text-accent-ink">
                    <Check size={14} weight="bold" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-[12px] text-on-ink/55 num">
                <span className="line-through decoration-on-ink/30">{kcal(data.projected_before.kcal)}</span>{" → "}
                <span className="text-on-ink font-bold">{kcal(data.projected_after.kcal)}</span>{data.target ? ` / ${kcal(data.target.kcal)} kcal` : " kcal"}
                {" · "}<MacroName k="protein_g" /> {grams(data.projected_after.protein_g, 0)} g
              </div>
              <Button size="sm" variant="accent" loading={accept.isPending && (accept.variables?.length ?? 0) > 1}
                onClick={() => accept.mutate(data.adjustments.map((a) => ({ item_id: a.item_id, to_quantity: a.to_quantity })))}>
                Apply {data.adjustments.length > 1 ? "all" : ""} <ArrowRight size={13} weight="bold" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
