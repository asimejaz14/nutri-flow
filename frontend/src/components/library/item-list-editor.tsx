"use client";

import { Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { FoodPicker } from "@/components/food/food-picker";
import { Button } from "@/components/ui/button";
import { Stepper } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { fmt, portionText } from "@/lib/format";
import { spring } from "@/lib/motion";
import { gramsFor, nutrientsFor, sumNutrients } from "@/lib/portion";
import type { Food, Nutrients, PlanItem } from "@/lib/types";

export interface DraftItem {
  key: string;
  name: string;
  food_id: number | null;
  recipe_id: number | null;
  quantity: number;
  unit: string;
  serving_unit_id: number | null;
  food?: Food;
  /** server-calculated reference for scaling when the food object isn't loaded */
  basis?: { quantity: number; nutrients: Nutrients; grams: number };
  note?: string | null;
}

let n = 0;
export const draftKey = () => `d${++n}`;

export function fromPlanItem(i: PlanItem & { note?: string | null }): DraftItem {
  return {
    key: draftKey(),
    name: i.name,
    food_id: i.food_id,
    recipe_id: i.recipe_id,
    quantity: Number(i.quantity),
    unit: i.unit,
    serving_unit_id: i.serving_unit_id,
    basis: { quantity: Number(i.quantity), nutrients: i.nutrients, grams: Number(i.grams) },
    note: i.note ?? null,
  };
}

export function draftNutrients(d: DraftItem): Nutrients {
  if (d.food) return nutrientsFor(d.food, gramsFor(d.food, d.quantity, d.unit, d.serving_unit_id));
  if (d.basis && d.basis.quantity > 0) {
    const f = d.quantity / d.basis.quantity;
    return Object.fromEntries(Object.entries(d.basis.nutrients).map(([k, v]) => [k, Number(v) * f])) as Nutrients;
  }
  return sumNutrients([]);
}

export function draftGrams(d: DraftItem): number {
  if (d.food) return gramsFor(d.food, d.quantity, d.unit, d.serving_unit_id) ?? 0;
  if (d.basis && d.basis.quantity > 0) return (d.basis.grams * d.quantity) / d.basis.quantity;
  return 0;
}

export const toItemIn = (d: DraftItem) => ({ food_id: d.food_id, recipe_id: d.recipe_id, quantity: d.quantity, unit: d.unit, serving_unit_id: d.serving_unit_id, ...(d.note !== undefined ? { note: d.note } : {}) });

export function ItemListEditor({ items, onChange, addLabel = "Add ingredient", emptyText }: { items: DraftItem[]; onChange: (v: DraftItem[]) => void; addLabel?: string; emptyText: string }) {
  const [picking, setPicking] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {items.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
          <AnimatePresence initial={false}>
            {items.map((d) => {
              const nn = draftNutrients(d);
              const step = d.unit === "g" || d.unit === "ml" ? 10 : 0.5;
              return (
                <motion.li key={d.key} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring} className="overflow-hidden">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-sm font-semibold">{d.name}</p>
                      <p className="tnum text-xs text-muted">
                        {portionText(d.quantity, d.unit)} · {fmt(nn.energy_kcal)} kcal · {fmt(nn.protein_g)}g P
                      </p>
                    </div>
                    <Stepper label={`Quantity of ${d.name}`} value={d.quantity} step={step} onChange={(q) => onChange(items.map((x) => (x.key === d.key ? { ...x, quantity: q } : x)))} className="h-9" />
                    <button aria-label={`Remove ${d.name}`} onClick={() => onChange(items.filter((x) => x.key !== d.key))} className="grid size-9 place-items-center rounded-full text-muted hover:bg-over-soft hover:text-over">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="rounded-block border border-dashed border-line-strong px-4 py-4 text-sm text-muted">{emptyText}</p>
      )}
      <Button variant="quiet" size="sm" icon={<Plus className="size-4" />} onClick={() => setPicking(true)} className="self-start">
        {addLabel}
      </Button>
      <Sheet open={picking} onOpenChange={setPicking} title={addLabel} size="md">
        <FoodPicker
          autoFocus
          showQuick
          onPick={(food, p) =>
            onChange([...items, { key: draftKey(), name: food.name, food_id: food.id, recipe_id: null, food, ...p }])
          }
        />
      </Sheet>
    </div>
  );
}
