"use client";
import { DotsSixVertical, Plus, Trash } from "@phosphor-icons/react";
import { AnimatePresence, Reorder, useDragControls } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/ui/misc";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Sheet } from "@/components/ui/sheet";
import { MacroInline } from "@/components/charts/macro-bar";
import { api } from "@/lib/api";
import { addN, emptyNutrients, kcal, scaleN, unitLabel } from "@/lib/format";
import type { Food, Item, Nutrients, Recipe } from "@/lib/types";
import { defaultPortion, nutrientsFor, stepFor } from "@/lib/units";
import { FoodPicker } from "./food-picker";
import { Select } from "@/components/ui/select";

export type EditorItem = {
  key: string;
  kind: "food" | "recipe";
  id: number;
  name: string;
  quantity: number | "";
  unit: string;
  units: string[];
  estimate?: boolean;
  food?: Food;
  recipe?: Recipe;
  base?: { nutrients: Nutrients; quantity: number; unit: string };
};

let seq = 0;
const k = () => `e${++seq}`;

export const fromItem = (i: Item): EditorItem => ({
  key: k(), kind: i.kind, id: (i.food_id ?? i.recipe_id)!, name: i.name, quantity: i.quantity, unit: i.unit, units: i.units,
  estimate: i.data_quality === "estimate", base: { nutrients: i.nutrients, quantity: i.quantity, unit: i.unit },
});

export function itemNutrients(it: EditorItem): Nutrients | null {
  const q = typeof it.quantity === "number" ? it.quantity : 0;
  if (!(q > 0)) return null;
  if (it.food) return nutrientsFor(it.food, q, it.unit).n;
  if (it.recipe) return it.unit === "serving" ? scaleN(it.recipe.per_serving, q) : it.recipe.per100 ? scaleN(it.recipe.per100, q / 100) : null;
  if (it.base && it.base.unit === it.unit) return scaleN(it.base.nutrients, q / it.base.quantity);
  return null;
}

export const totalOf = (items: EditorItem[]) => items.reduce((acc, it) => addN(acc, itemNutrients(it) ?? emptyNutrients()), emptyNutrients());
export const toPayload = (items: EditorItem[]) =>
  items.map((it) => ({ [it.kind === "food" ? "food_id" : "recipe_id"]: it.id, quantity: it.quantity, unit: it.unit }));
export const itemsValid = (items: EditorItem[]) => items.every((it) => typeof it.quantity === "number" && it.quantity > 0 && itemNutrients(it) !== null);

/** Reorderable list of foods/recipes with quantities — recipes, saved meals and plan meals all use this. */
export function ItemsEditor({ items, onChange, allowRecipes = true, addLabel = "Add food", compact }: {
  items: EditorItem[]; onChange: (items: EditorItem[]) => void; allowRecipes?: boolean; addLabel?: string; compact?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const update = (key: string, patch: Partial<EditorItem>) => onChange(items.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const changeUnit = async (it: EditorItem, unit: string) => {
    update(it.key, { unit });
    if (it.kind === "food" && !it.food) {
      const food = await api<Food>(`/foods/${it.id}`);
      onChange(items.map((x) => (x.key === it.key ? { ...x, unit, food } : x)));
    }
  };
  return (
    <div>
      <Reorder.Group axis="y" values={items} onReorder={onChange} className="flex flex-col">
        <AnimatePresence initial={false}>
          {items.map((it) => <Row key={it.key} it={it} compact={compact} onQty={(q) => update(it.key, { quantity: q })} onUnit={(u) => changeUnit(it, u)} onRemove={() => onChange(items.filter((x) => x.key !== it.key))} />)}
        </AnimatePresence>
      </Reorder.Group>
      {!items.length && <p className="text-[13px] text-ink-3 py-3">No items yet.</p>}
      <Button size="sm" variant="secondary" className="mt-2" onClick={() => setPicking(true)}><Plus size={14} weight="bold" />{addLabel}</Button>
      <Sheet open={picking} onClose={() => setPicking(false)} title={addLabel}>
        <FoodPicker includeRecipes={allowRecipes} onPick={(p) => {
          if (p.kind === "food") {
            const d = defaultPortion(p.food);
            const unit = p.food.units.includes(d.unit) ? d.unit : "g";
            onChange([...items, { key: k(), kind: "food", id: p.food.id, name: p.food.name, quantity: unit === d.unit ? d.quantity : 100, unit, units: p.food.units, food: p.food, estimate: p.food.data_quality === "estimate" }]);
          } else if (p.kind === "recipe") {
            onChange([...items, { key: k(), kind: "recipe", id: p.recipe.id, name: p.recipe.name, quantity: 1, unit: "serving", units: p.recipe.per100 ? ["serving", "g"] : ["serving"], recipe: p.recipe }]);
          }
          setPicking(false);
        }} />
      </Sheet>
    </div>
  );
}

function Row({ it, onQty, onUnit, onRemove, compact }: { it: EditorItem; onQty: (q: number | "") => void; onUnit: (u: string) => void; onRemove: () => void; compact?: boolean }) {
  const controls = useDragControls();
  const n = itemNutrients(it);
  return (
    <Reorder.Item value={it} dragListener={false} dragControls={controls} as="div"
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}
      whileDrag={{ scale: 1.01, boxShadow: "var(--shadow-overlay)", borderRadius: 10, backgroundColor: "var(--surface)" }}
      className="relative grid grid-cols-[20px_minmax(0,1fr)_auto] sm:grid-cols-[20px_minmax(0,1fr)_auto_auto_auto] gap-x-3 gap-y-2 items-center py-2.5 border-b border-line last:border-0 bg-surface">
      <button aria-label="Drag to reorder" onPointerDown={(e) => controls.start(e)} className="touch-none cursor-grab active:cursor-grabbing text-ink-3 hover:text-ink-2 grid place-items-center">
        <DotsSixVertical size={16} weight="bold" />
      </button>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[14px] truncate">{it.name}</span>
          {it.kind === "recipe" && <Mark>Recipe</Mark>}
          {it.estimate && <Mark tone="warn">Est.</Mark>}
        </div>
        {!compact && (n ? <MacroInline n={n} /> : <span className="text-[12px] text-danger">{typeof it.quantity === "number" ? "Unit not available" : "Enter a quantity"}</span>)}
      </div>
      <div className="col-start-2 sm:col-start-auto flex gap-2 items-center">
        <NumberStepper size="sm" className="w-32" value={it.quantity} step={stepFor(it.unit)} onChange={onQty} ariaLabel={`Quantity of ${it.name}`} />
        <Select aria-label="Unit" value={it.unit} onValueChange={onUnit} className="!h-8 !w-[116px] !px-3 text-[13px]"
          options={it.units.map((u) => ({ value: u, label: unitLabel(u, 2) }))} />
      </div>
      <span className="row-start-1 col-start-3 sm:row-start-auto sm:col-start-auto num text-[14px] text-right min-w-12">{n ? kcal(n.kcal) : "—"}</span>
      <Button size="icon-sm" variant="ghost" aria-label={`Remove ${it.name}`} onClick={onRemove} className="row-start-2 col-start-3 sm:row-start-auto sm:col-start-auto justify-self-end"><Trash size={14} /></Button>
    </Reorder.Item>
  );
}
