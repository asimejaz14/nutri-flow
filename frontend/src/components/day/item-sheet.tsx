"use client";

import { useQuery } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { FoodPicker } from "@/components/food/food-picker";
import { MacroLine } from "@/components/food/macro-line";
import { PortionEditor, type Portion } from "@/components/food/portion-editor";
import { Button } from "@/components/ui/button";
import { ConfidenceMark, Stepper } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt, portionText } from "@/lib/format";
import type { Food, Nutrients, PlanItem } from "@/lib/types";

export interface Alternative {
  food: Food;
  portion_g: number;
  suggested: { quantity: number; unit: string; serving_unit_id: number | null; grams?: number };
  nutrients: Nutrients;
  delta: Nutrients;
  similarity: number;
}

type Tab = "amount" | "similar" | "search";

/** Edit one planned item for this day only: change the amount, swap in a similar food, or remove it. */
export function ItemSheet({
  item,
  meal,
  onClose,
  onAdjust,
  onReplace,
  onRemove,
  onRestore,
  busy,
  scopeNote = "changes apply to this day only",
}: {
  item: PlanItem | null;
  meal: { name: string } | null;
  onClose: () => void;
  onAdjust: (p: Portion) => void;
  onReplace: (food: Food, p: Portion) => void;
  onRemove: () => void;
  onRestore: () => void;
  busy: boolean;
  scopeNote?: string;
}) {
  const [tab, setTab] = useState<Tab>("amount");
  const [mode, setMode] = useState<"energy" | "protein">("energy");
  const [sameCat, setSameCat] = useState(false);
  const [portion, setPortion] = useState<Portion | null>(null);
  const open = !!item;

  useEffect(() => {
    if (item) {
      setTab("amount");
      setPortion({ quantity: Number(item.quantity), unit: item.unit, serving_unit_id: item.serving_unit_id });
    }
  }, [item]);

  const food = useQuery({
    queryKey: ["food", item?.food_id],
    queryFn: () => api.get<Food>(`/foods/${item!.food_id}`),
    enabled: open && !!item?.food_id,
  });
  const alts = useQuery({
    queryKey: ["alternatives", item?.food_id, item?.recipe_id, item?.quantity, item?.unit, mode, sameCat],
    queryFn: () =>
      api.post<{ items: Alternative[] }>("/foods/alternatives", {
        food_id: item!.food_id,
        recipe_id: item!.recipe_id,
        quantity: item!.quantity,
        unit: item!.unit,
        serving_unit_id: item!.serving_unit_id,
        mode,
        same_category: sameCat,
        limit: 12,
      }),
    enabled: open && tab === "similar",
  });

  const changed = item && item.change_type && item.change_type !== "original";

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={item?.name ?? ""}
      description={meal ? `${meal.name} · ${item ? portionText(Number(item.quantity), item.unit) : ""} · ${scopeNote}` : undefined}
      size="md"
    >
      {item ? (
        item.deleted ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted">You removed this from today&apos;s plan. Your saved plan still has it.</p>
            <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={onRestore} loading={busy}>
              Put it back
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Segmented<Tab>
              label="Edit item"
              value={tab}
              onChange={setTab}
              className="w-full"
              options={[
                { value: "amount", label: "Amount" },
                { value: "similar", label: "Similar foods" },
                { value: "search", label: "Search" },
              ]}
            />
            {tab === "amount" ? (
              <div className="flex flex-col gap-4">
                {item.food_id ? (
                  food.data && portion ? (
                    <PortionEditor food={food.data} value={portion} onChange={setPortion} />
                  ) : (
                    <Skeleton className="h-20" />
                  )
                ) : portion ? (
                  <div className="flex items-center gap-3">
                    <Stepper label="Servings" value={portion.quantity} step={0.25} onChange={(q) => setPortion({ ...portion, quantity: q })} />
                    <span className="text-sm text-muted">{item.unit}</span>
                  </div>
                ) : null}
                {changed && item.original ? (
                  <p className="rounded-ctl bg-ink/[0.04] px-3 py-2 text-xs text-muted">
                    Originally {item.original.name}, {portionText(Number(item.original.quantity), item.original.unit)}
                    {item.original.from_meal ? ` (from ${item.original.from_meal})` : ""}.
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={onRemove} className="text-over hover:bg-over-soft hover:text-over">
                      Remove
                    </Button>
                    {changed ? (
                      <Button variant="ghost" size="sm" icon={<RotateCcw className="size-4" />} onClick={onRestore}>
                        Restore original
                      </Button>
                    ) : null}
                  </div>
                  <Button
                    variant="primary"
                    loading={busy}
                    disabled={!portion || !Number.isFinite(portion.quantity) || portion.quantity <= 0}
                    onClick={() => portion && onAdjust(portion)}
                  >
                    Save amount
                  </Button>
                </div>
              </div>
            ) : null}
            {tab === "similar" ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Segmented
                    size="sm"
                    label="Match on"
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: "energy", label: "Same calories" },
                      { value: "protein", label: "Same protein" },
                    ]}
                  />
                  {item.food_id ? (
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" checked={sameCat} onChange={(e) => setSameCat(e.target.checked)} className="size-4 accent-[var(--accent)]" />
                      Same category only
                    </label>
                  ) : null}
                </div>
                <p className="text-2xs text-faint">
                  Portions are scaled to match {mode === "energy" ? "the calories" : "the protein"} of {item.name.toLowerCase()} ({fmt(item.nutrients.energy_kcal)} kcal,{" "}
                  {fmt(item.nutrients.protein_g)} g protein). Ranked by how closely the macros line up.
                </p>
                {alts.isPending ? (
                  <div className="space-y-2">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-16" />
                    ))}
                  </div>
                ) : alts.data?.items.length ? (
                  <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
                    {alts.data.items.map((a) => (
                      <li key={a.food.id} className="flex items-center gap-3 px-3.5 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                            {a.food.name} <ConfidenceMark confidence={a.food.confidence} />
                          </p>
                          <p className="tnum text-xs text-muted">{portionText(Number(a.suggested.quantity), a.suggested.unit)}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3">
                            <MacroLine n={a.nutrients} size="2xs" />
                            <Delta d={a.delta.protein_g} label="P" />
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy}
                          onClick={() => onReplace(a.food, { quantity: Number(a.suggested.quantity), unit: a.suggested.unit, serving_unit_id: a.suggested.serving_unit_id })}
                        >
                          Use
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">No close matches. Try searching instead.</p>
                )}
              </div>
            ) : null}
            {tab === "search" ? <FoodPicker autoFocus showQuick actionLabel="Use instead" excludeId={item.food_id ?? undefined} onPick={onReplace} /> : null}
          </div>
        )
      ) : null}
    </Sheet>
  );
}

function Delta({ d, label }: { d: number; label: string }) {
  if (Math.abs(d) < 1) return null;
  return (
    <span className={cn("tnum text-2xs font-semibold", d > 0 ? "text-accent" : "text-muted")}>
      {d > 0 ? "+" : "−"}
      {fmt(Math.abs(d))}g {label}
    </span>
  );
}
