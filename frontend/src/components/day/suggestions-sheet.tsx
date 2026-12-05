"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Info } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt, fmtNutrient, NUTRIENTS, portionText } from "@/lib/format";
import { listItem, stagger } from "@/lib/motion";
import type { Nutrients, Suggestions } from "@/lib/types";

/**
 * Suggestions are optional and never applied silently: the user picks which adjustments to accept.
 * The engine caps each change and protects protein, so suggestions stay realistic.
 */
export function SuggestionsSheet({
  date,
  open,
  onOpenChange,
  onApply,
  busy,
}: {
  date: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onApply: (adj: { item_ref: string; quantity: number; unit: string }[]) => void;
  busy: boolean;
}) {
  const q = useQuery({ queryKey: ["day", date, "suggestions"], queryFn: () => api.get<Suggestions>(`/day/${date}/suggestions`), enabled: open });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (q.data) setPicked(new Set(q.data.adjustments.map((a) => a.item_ref)));
  }, [q.data]);

  const s = q.data;
  const after = useMemo<Nutrients | null>(() => {
    if (!s) return null;
    const out = { ...s.before };
    for (const a of s.adjustments) if (picked.has(a.item_ref)) for (const k of Object.keys(out) as (keyof Nutrients)[]) out[k] += Number(a.delta[k] ?? 0);
    return out;
  }, [s, picked]);

  const toggle = (ref: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(ref)) n.delete(ref);
      else n.add(ref);
      return n;
    });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Adjust the rest of today"
      description="Suggestions only change today's remaining meals. Your saved plan stays as it is."
      size="md"
      footer={
        s?.adjustments.length ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted">
              {picked.size} of {s.adjustments.length} selected
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Keep plan as is
              </Button>
              <Button
                variant="primary"
                disabled={!picked.size}
                loading={busy}
                onClick={() =>
                  onApply(s.adjustments.filter((a) => picked.has(a.item_ref)).map((a) => ({ item_ref: a.item_ref, quantity: a.to_quantity, unit: a.unit })))
                }
              >
                Apply {picked.size === 1 ? "change" : "changes"}
              </Button>
            </div>
          </div>
        ) : null
      }
    >
      {q.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-24" />
          <Skeleton className="h-16" />
        </div>
      ) : s ? (
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-base font-bold">{s.headline}</p>
            <p className="mt-1 text-sm text-muted">{s.message}</p>
          </div>

          {s.target && after ? <Compare target={s.target} before={s.before} after={after} /> : null}

          {s.adjustments.length ? (
            <motion.ul variants={stagger()} initial="hidden" animate="show" className="flex flex-col gap-2">
              {s.adjustments.map((a) => {
                const on = picked.has(a.item_ref);
                return (
                  <motion.li key={a.item_ref} variants={listItem}>
                    <button
                      onClick={() => toggle(a.item_ref)}
                      aria-pressed={on}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-block border p-3.5 text-left transition-colors",
                        on ? "border-accent-line bg-accent-soft" : "border-line bg-surface hover:border-line-strong",
                      )}
                    >
                      <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-[6px] border transition-colors", on ? "border-accent bg-accent text-accent-ink" : "border-line-strong")}>
                        {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">
                          {a.name} <span className="font-normal text-muted">· {a.meal_name}</span>
                        </span>
                        <span className="tnum mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                          {portionText(a.from_quantity, a.unit)} <ArrowRight className="size-3 text-muted" /> <span className="font-semibold">{portionText(a.to_quantity, a.unit)}</span>
                          <span className={cn("ml-1 font-semibold", a.delta.energy_kcal < 0 ? "text-muted" : "text-accent")}>
                            {a.delta.energy_kcal > 0 ? "+" : "−"}
                            {fmt(Math.abs(a.delta.energy_kcal))} kcal
                          </span>
                        </span>
                        <span className="mt-1 block text-2xs text-muted">{a.reason}</span>
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </motion.ul>
          ) : null}

          {s.notes.length ? (
            <ul className="flex flex-col gap-1.5">
              {s.notes.map((n) => (
                <li key={n} className="flex gap-2 text-xs text-muted">
                  <Info className="mt-0.5 size-3.5 shrink-0" /> {n}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

function Compare({ target, before, after }: { target: Record<string, number>; before: Nutrients; after: Nutrients }) {
  return (
    <table className="tnum w-full text-xs">
      <thead>
        <tr className="text-left text-muted">
          <th className="pb-2 font-medium">Day total</th>
          <th className="pb-2 text-right font-medium">Target</th>
          <th className="pb-2 text-right font-medium">Now</th>
          <th className="pb-2 text-right font-medium">With changes</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line border-t border-line">
        {NUTRIENTS.slice(0, 4).map((n) => {
          const t = target[n.key];
          const diff = (v: number) => (t ? Math.abs(v - t) / t : 0);
          const better = diff(after[n.key]) < diff(before[n.key]) - 0.005;
          return (
            <tr key={n.key}>
              <td className="py-2 font-semibold" style={{ color: n.key === "energy_kcal" ? undefined : n.color }}>
                {n.label}
              </td>
              <td className="py-2 text-right text-muted">{fmtNutrient(n.key, t)}</td>
              <td className="py-2 text-right">{fmtNutrient(n.key, before[n.key])}</td>
              <td className={cn("py-2 text-right font-semibold", better && "text-accent")}>{fmtNutrient(n.key, after[n.key])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
