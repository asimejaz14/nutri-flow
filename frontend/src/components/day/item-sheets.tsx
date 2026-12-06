"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Swap } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Mark, Skeleton } from "@/components/ui/misc";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { FoodPicker } from "@/components/food/food-picker";
import { api } from "@/lib/api";
import { grams, kcal, portion, scaleN, signed, unitLabel } from "@/lib/format";
import type { Alternative, DayItem, DayMeal, Food, Nutrients } from "@/lib/types";
import { nutrientsFor, stepFor } from "@/lib/units";
import { MacroName } from "@/components/charts/macro-bar";
import { Select } from "@/components/ui/select";

export function DeltaRow({ before, after }: { before: Nutrients; after: Nutrients }) {
  const cells = [
    { k: "kcal" as const, l: "kcal", f: (n: number) => kcal(n) },
    { k: "protein_g" as const, l: "Protein", f: (n: number) => grams(n) },
    { k: "carbs_g" as const, l: "Carbs", f: (n: number) => grams(n) },
    { k: "fat_g" as const, l: "Fat", f: (n: number) => grams(n) },
  ];
  return (
    <div className="grid grid-cols-4 gap-2">
      {cells.map((c) => {
        const d = after[c.k] - before[c.k];
        const tone = Math.abs(d) < (c.k === "kcal" ? 10 : 1) ? "text-ink-3" : c.k === "protein_g" ? (d > 0 ? "text-ok" : "text-[color-mix(in_oklch,var(--warn)_70%,var(--ink))]") : "text-ink-2";
        return (
          <div key={c.k} className="rounded-[var(--radius-sm)] bg-surface-2 px-2.5 py-2">
            <div className="text-[11px] text-ink-3">{c.l}</div>
            <div className="num text-[14px] text-ink">{c.f(after[c.k])}</div>
            <div className={cn("num text-[11px]", tone)}>{signed(d, c.f)}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Replace one food in a planned meal; alternatives ranked by similarity with portions solved to match. */
export function ReplaceSheet({ date, item, onClose, onConfirm, pending }: {
  date: string; item: DayItem | null; onClose: () => void; pending: boolean;
  onConfirm: (v: { food_id: number; quantity: number; unit: string }) => void;
}) {
  const [scope, setScope] = useState<"similar" | "category" | "search">("similar");
  const [chosen, setChosen] = useState<{ food: Food; quantity: number | ""; unit: string } | null>(null);
  useEffect(() => { setChosen(null); setScope("similar"); }, [item?.id]);
  const alts = useQuery({
    queryKey: ["alternatives", item?.id, scope],
    queryFn: () => api<{ original: Nutrients; items: Alternative[] }>(`/days/${date}/items/${item!.id}/alternatives?same_category=${scope === "category"}&limit=12`),
    enabled: !!item && scope !== "search",
  });
  const preview = useMemo(() => {
    if (!chosen || typeof chosen.quantity !== "number") return null;
    return nutrientsFor(chosen.food, chosen.quantity, chosen.unit).n;
  }, [chosen]);

  return (
    <Sheet open={!!item} onClose={onClose} width={560} title="Replace food" description={item ? <>Replacing <span className="text-ink-2">{portion(item.quantity, item.unit)} {item.name}</span> · today only, your plan stays unchanged</> : null}
      footer={chosen && (
        <Button variant="primary" loading={pending} disabled={!preview} onClick={() => chosen && typeof chosen.quantity === "number" && onConfirm({ food_id: chosen.food.id, quantity: chosen.quantity, unit: chosen.unit })}>
          Replace with {chosen.food.name.split(",")[0]}
        </Button>
      )}>
      {item && (
        <div className="flex flex-col gap-4">
          {chosen ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-[14px]">
                <span className="text-ink-3 line-through decoration-ink-3/60 truncate">{item.name}</span>
                <ArrowRight size={14} className="text-ink-3 shrink-0" />
                <span className="text-ink font-medium truncate">{chosen.food.name}</span>
              </div>
              <div className="flex gap-2">
                <NumberStepper className="w-40" value={chosen.quantity} step={stepFor(chosen.unit)} onChange={(v) => setChosen({ ...chosen, quantity: v })} ariaLabel="Quantity" />
                <Select aria-label="Unit" value={chosen.unit} onChange={(e) => setChosen({ ...chosen, unit: e.target.value })} className="field-input !w-auto">
                  {chosen.food.units.map((u) => <option key={u} value={u}>{unitLabel(u, 2)}</option>)}
                </Select>
              </div>
              {preview && <DeltaRow before={item.nutrients} after={preview} />}
              <Button variant="ghost" size="sm" className="self-start" onClick={() => setChosen(null)}>Choose a different food</Button>
            </div>
          ) : (
            <>
              <Segmented value={scope} onChange={setScope} className="w-full" options={[
                { value: "similar", label: "Most similar" }, { value: "category", label: "Same category" }, { value: "search", label: "Search" },
              ]} />
              {scope === "search" ? (
                <FoodPicker onPick={(p) => p.kind === "food" && setChosen({ food: p.food, quantity: p.food.default_unit === "g" ? Math.round(item.grams ?? 100) : 1, unit: p.food.default_unit })} />
              ) : alts.isLoading ? (
                <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}</div>
              ) : (
                <ul className="flex flex-col">
                  {alts.data?.items.map((a) => (
                    <li key={a.food.id}>
                      <button onClick={() => setChosen({ food: a.food, quantity: a.suggested_quantity, unit: "g" })}
                        className="pressable w-full flex items-center gap-3 py-3 px-2 -mx-2 rounded-[var(--radius-md)] text-left hover:bg-surface-2">
                        <Similarity score={a.score} />
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] text-ink truncate">{a.food.name}</div>
                          <div className="num text-[12px] text-ink-3">{Math.round(a.suggested_quantity)} g · <MacroName k="protein_g" /> {signed(a.delta.protein_g)} · <MacroName k="carbs_g" /> {signed(a.delta.carbs_g)} · <MacroName k="fat_g" /> {signed(a.delta.fat_g)}</div>
                        </div>
                        <span className="num text-[14px]">{kcal(a.nutrients.kcal)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Similarity({ score }: { score: number }) {
  const r = 9, c = 2 * Math.PI * r;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" className="-rotate-90 shrink-0" aria-label={`${Math.round(score)}% similar`}>
      <circle cx="12" cy="12" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="3" />
      <circle cx="12" cy="12" r={r} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} />
    </svg>
  );
}

/** Adjust a planned portion with a live before/after comparison. */
export function AdjustSheet({ item, onClose, onConfirm, pending }: { item: DayItem | null; onClose: () => void; pending: boolean; onConfirm: (q: number, unit: string) => void }) {
  const [q, setQ] = useState<number | "">(item?.quantity ?? "");
  useEffect(() => setQ(item?.quantity ?? ""), [item?.id, item?.quantity]);
  if (!item) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const after = typeof q === "number" && q > 0 ? scaleN(item.nutrients, q / item.quantity) : null;
  return (
    <Sheet open={!!item} onClose={onClose} width={460} title="Adjust portion" description={`${item.name} · today only`}
      footer={<Button variant="primary" loading={pending} disabled={!after || q === item.quantity} onClick={() => typeof q === "number" && onConfirm(q, item.unit)}>Save portion</Button>}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <NumberStepper className="w-44" value={q} step={stepFor(item.unit)} onChange={setQ} ariaLabel="Quantity" />
          <span className="text-[14px] text-ink-2">{unitLabel(item.unit, typeof q === "number" ? q : 2)}</span>
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {[0.5, 0.75, 1.25, 1.5].map((f) => (
            <button key={f} onClick={() => setQ(Math.round(item.quantity * f * 100) / 100)} className="pressable h-7 px-2.5 rounded-[6px] border border-line-strong text-[12px] text-ink-2 hover:text-ink hover:bg-surface-2 num">
              ×{f}
            </button>
          ))}
        </div>
        {after && <DeltaRow before={item.nutrients} after={after} />}
      </div>
    </Sheet>
  );
}

/** Swap the full contents of two meal slots. */
export function SwapSheet({ meal, meals, onClose, onConfirm, pending }: { meal: DayMeal | null; meals: DayMeal[]; onClose: () => void; pending: boolean; onConfirm: (other: number) => void }) {
  const others = meals.filter((m) => m.id !== meal?.id && m.status !== "eaten");
  return (
    <Sheet open={!!meal} onClose={onClose} width={460} title="Swap meals" description={meal ? `Move ${meal.name}'s foods into another slot, and that slot's foods into ${meal.name}.` : null}>
      <ul className="flex flex-col gap-2">
        {others.length === 0 && <p className="text-[13px] text-ink-3">No other un-eaten meals to swap with.</p>}
        {others.map((o) => (
          <li key={o.id}>
            <button disabled={pending} onClick={() => onConfirm(o.id)} className="pressable w-full card p-3.5 flex items-center gap-3 text-left hover:border-accent-line hover:bg-accent-soft/40">
              <Swap size={18} className="text-accent" />
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-medium">{o.name}</div>
                <div className="text-[12px] text-ink-3 truncate">{o.items.map((i) => i.name).join(", ") || "Empty"}</div>
              </div>
              <span className="num text-[13px] text-ink-2">{kcal(o.planned_totals.kcal)} kcal</span>
            </button>
          </li>
        ))}
      </ul>
      {meal && meal.items.some((i) => i.data_quality === "estimate") && <Mark tone="warn" className="mt-3">Contains estimated foods</Mark>}
    </Sheet>
  );
}
