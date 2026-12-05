"use client";

import { useMutation } from "@tanstack/react-query";
import { BookmarkCheck, ChefHat, Minus, Plus, Sparkles, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FoodPicker } from "@/components/food/food-picker";
import { MacroLine } from "@/components/food/macro-line";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmt, fmtQty, nowTime, portionText, todayISO, dayLabel } from "@/lib/format";
import { spring } from "@/lib/motion";
import { gramsFor, nutrientsFor, sumNutrients } from "@/lib/portion";
import { useMealCategories, useRecipes, useRefreshNutrition, useSavedMeals } from "@/lib/queries";
import type { Food, FoodLog, MealCategory, Nutrients } from "@/lib/types";
import { DescribeTab } from "./describe-tab";
import { EstimateTab, type EstimateValue } from "./estimate-tab";

export interface CartItem {
  key: string;
  name: string;
  quantity: number;
  unit: string;
  serving_unit_id: number | null;
  food?: Food;
  recipe_id?: number;
  recipePerUnit?: Nutrients;
  estimate?: EstimateValue;
  from: "manual" | "natural_language" | "estimate";
}

type Tab = "search" | "describe" | "saved" | "estimate";

let seq = 0;
const nextKey = () => `c${++seq}`;

export function cartNutrients(c: CartItem): Nutrients {
  if (c.food) return nutrientsFor(c.food, gramsFor(c.food, c.quantity, c.unit, c.serving_unit_id));
  if (c.recipePerUnit) return Object.fromEntries(Object.entries(c.recipePerUnit).map(([k, v]) => [k, Number(v) * c.quantity])) as Nutrients;
  const e = c.estimate!;
  return { energy_kcal: e.energy_kcal, protein_g: e.protein_g, carbs_g: e.carbs_g, fat_g: e.fat_g, fiber_g: 0, sugar_g: 0 };
}

function guessCategory(cats: MealCategory[] | undefined, time: string): number | null {
  if (!cats?.length) return null;
  const withTime = cats.filter((c) => c.default_time).sort((a, b) => a.default_time!.localeCompare(b.default_time!));
  let pick = withTime[0];
  for (const c of withTime) if (c.default_time! <= time) pick = c;
  return pick?.id ?? cats[0].id;
}

export function LogSheet({
  open,
  onOpenChange,
  date,
  mealCategoryId,
  initialTab = "search",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  date: string;
  mealCategoryId?: number | null;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [time, setTime] = useState(nowTime());
  const cats = useMealCategories();
  const [category, setCategory] = useState<number | null | undefined>(mealCategoryId);
  const effectiveCategory = category === undefined ? guessCategory(cats.data, time) : category;
  const [estimateName, setEstimateName] = useState("");
  const refresh = useRefreshNutrition();

  const total = useMemo(() => sumNutrients(cart.map(cartNutrients)), [cart]);
  const add = (item: Omit<CartItem, "key">) => {
    setCart((c) => [...c, { ...item, key: nextKey() }]);
  };

  const submit = useMutation({
    mutationFn: () => {
      const from = new Set(cart.map((c) => c.from));
      const source = from.has("natural_language") ? "natural_language" : from.size === 1 && from.has("estimate") ? "estimate" : "manual";
      return api.post<FoodLog>("/logs", {
        log_date: date,
        logged_time: time || null,
        meal_category_id: effectiveCategory,
        source,
        items: cart.map((c) =>
          c.estimate
            ? { quantity: 1, unit: "serving", estimate: { ...c.estimate, grams: c.estimate.grams || null } }
            : { food_id: c.food?.id ?? null, recipe_id: c.recipe_id ?? null, quantity: c.quantity, unit: c.unit, serving_unit_id: c.serving_unit_id },
        ),
      });
    },
    onSuccess: (log) => {
      refresh(date);
      onOpenChange(false);
      toast.success(`Logged ${log.items.length === 1 ? log.items[0].name : `${log.items.length} items`}`, {
        description: `${fmt(log.totals.energy_kcal)} kcal · ${fmt(log.totals.protein_g)} g protein`,
        action: {
          label: "Undo",
          onClick: () => api.del(`/logs/${log.id}`).then(() => refresh(date)),
        },
      });
    },
  });

  const logSaved = useMutation({
    mutationFn: (v: { id: number; multiplier: number }) =>
      api.post<FoodLog>("/logs", { log_date: date, logged_time: time || null, meal_category_id: effectiveCategory, saved_meal_id: v.id, multiplier: v.multiplier }),
    onSuccess: (log) => {
      refresh(date);
      onOpenChange(false);
      toast.success(`Logged ${log.meal_label ?? "saved meal"}`, {
        description: `${fmt(log.totals.energy_kcal)} kcal · ${fmt(log.totals.protein_g)} g protein`,
        action: { label: "Undo", onClick: () => api.del(`/logs/${log.id}`).then(() => refresh(date)) },
      });
    },
  });

  const isToday = date === todayISO();

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={isToday ? "Log food" : `Log food · ${dayLabel(date)}`}
      size="lg"
      bodyClassName="!pt-0"
      footer={
        <AnimatePresence initial={false}>
          {cart.length ? (
            <motion.div key="cart" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} className="overflow-hidden">
              <Cart items={cart} setItems={setCart} />
              <div className="flex items-center justify-between gap-3 pt-3">
                <MacroLine n={total} />
                <Button variant="primary" size="lg" loading={submit.isPending} onClick={() => submit.mutate()}>
                  Log {cart.length === 1 ? "item" : `${cart.length} items`}
                </Button>
              </div>
            </motion.div>
          ) : (
            <p key="hint" className="text-xs text-muted">
              Tap <span className="font-bold text-accent">+</span> to add a usual portion, or a food&apos;s name to pick an amount.
            </p>
          )}
        </AnimatePresence>
      }
    >
      <div className="sticky top-0 z-10 -mx-5 mb-4 flex flex-col gap-3 bg-surface px-5 pb-3 pt-1 sm:-mx-6 sm:px-6">
        <div className="flex gap-2">
          <Select
            aria-label="Meal"
            value={effectiveCategory ?? ""}
            onChange={(e) => setCategory(e.target.value ? Number(e.target.value) : null)}
            wrapperClassName="flex-1"
          >
            {cats.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">No meal</option>
          </Select>
          <Input aria-label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-[7.5rem]" />
        </div>
        <Segmented<Tab>
          label="How to log"
          value={tab}
          onChange={setTab}
          options={[
            { value: "search", label: "Search" },
            { value: "describe", label: "Describe" },
            { value: "saved", label: "Saved" },
            { value: "estimate", label: "Estimate" },
          ]}
          className="w-full"
        />
      </div>

      {tab === "search" ? (
        <FoodPicker
          autoFocus
          onPick={(food, p) => {
            add({ name: food.name, food, ...p, from: "manual" });
            toast(`${food.name} added`, { duration: 1400 });
          }}
          onNotFound={(q) => {
            setEstimateName(q);
            setTab("estimate");
          }}
        />
      ) : null}
      {tab === "describe" ? (
        <DescribeTab
          onAdd={(items) => items.forEach((i) => add(i))}
          onEstimate={(name) => {
            setEstimateName(name);
            setTab("estimate");
          }}
        />
      ) : null}
      {tab === "saved" ? <SavedTab onLogMeal={(id, m) => logSaved.mutate({ id, multiplier: m })} busy={logSaved.isPending} onAddRecipe={add} /> : null}
      {tab === "estimate" ? (
        <EstimateTab
          initialName={estimateName}
          onAdd={(e) => {
            add({ name: e.name, quantity: 1, unit: "serving", serving_unit_id: null, estimate: e, from: "estimate" });
            toast(`${e.name} added as an estimate`, { duration: 1400 });
          }}
        />
      ) : null}
    </Sheet>
  );
}

function Cart({ items, setItems }: { items: CartItem[]; setItems: React.Dispatch<React.SetStateAction<CartItem[]>> }) {
  const update = (key: string, q: number) => setItems((all) => all.map((c) => (c.key === key ? { ...c, quantity: q } : c)));
  return (
    <ul className="max-h-[28vh] divide-y divide-line overflow-y-auto rounded-block border border-line">
      <AnimatePresence initial={false}>
        {items.map((c) => {
          const n = cartNutrients(c);
          const step = c.unit === "g" || c.unit === "ml" ? 10 : 0.5;
          return (
            <motion.li
              key={c.key}
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={spring}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {c.name}
                    {c.estimate ? <span className="ml-1.5 text-2xs font-semibold text-warn">≈ estimate</span> : null}
                  </p>
                  <p className="tnum text-xs text-muted">
                    {c.estimate ? "1 portion" : portionText(c.quantity, c.unit)} · {fmt(n.energy_kcal)} kcal · {fmt(n.protein_g)}g P
                  </p>
                </div>
                {!c.estimate ? (
                  <div className="flex items-center">
                    <button aria-label={`Less ${c.name}`} onClick={() => update(c.key, Math.max(step, +(c.quantity - step).toFixed(2)))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06]">
                      <Minus className="size-4" />
                    </button>
                    <span className="tnum w-9 text-center text-xs font-semibold">{fmtQty(c.quantity)}</span>
                    <button aria-label={`More ${c.name}`} onClick={() => update(c.key, +(c.quantity + step).toFixed(2))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06]">
                      <Plus className="size-4" />
                    </button>
                  </div>
                ) : null}
                <button aria-label={`Remove ${c.name}`} onClick={() => setItems((all) => all.filter((x) => x.key !== c.key))} className="grid size-8 place-items-center rounded-full text-muted hover:bg-over-soft hover:text-over">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}

function SavedTab({ onLogMeal, onAddRecipe, busy }: { onLogMeal: (id: number, m: number) => void; onAddRecipe: (c: Omit<CartItem, "key">) => void; busy: boolean }) {
  const meals = useSavedMeals();
  const recipes = useRecipes();
  return (
    <div className="flex flex-col gap-5">
      <section>
        <p className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-muted">
          <BookmarkCheck className="size-3.5" /> Saved meals
        </p>
        {meals.data?.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
            {meals.data.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{m.name}</p>
                  <p className="truncate text-xs text-muted">{m.items.map((i) => i.name).join(", ")}</p>
                  <MacroLine n={m.totals} size="2xs" className="mt-0.5" />
                </div>
                <Button size="sm" variant="secondary" loading={busy} onClick={() => onLogMeal(m.id, 1)}>
                  Log
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-block border border-dashed border-line-strong px-4 py-4 text-sm text-muted">
            Save a combination you eat often — from a journal entry or under Recipes &amp; meals — and log it here in one tap.
          </p>
        )}
      </section>
      <section>
        <p className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-muted">
          <ChefHat className="size-3.5" /> Recipes
        </p>
        {recipes.data?.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
            {recipes.data.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.name}</p>
                  <p className="tnum text-xs text-muted">
                    Per serving · {fmt(r.serving_weight_g)} g · {fmt(r.per_serving.energy_kcal)} kcal · {fmt(r.per_serving.protein_g)}g P
                  </p>
                </div>
                <button
                  aria-label={`Add a serving of ${r.name}`}
                  onClick={() => {
                    onAddRecipe({ name: r.name, quantity: 1, unit: "serving", serving_unit_id: null, recipe_id: r.id, recipePerUnit: r.per_serving, from: "manual" });
                    toast(`${r.name} added`, { duration: 1400 });
                  }}
                  className="grid size-9 place-items-center rounded-full text-accent hover:bg-accent-soft"
                >
                  <Plus className="size-5" strokeWidth={2.4} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-block border border-dashed border-line-strong px-4 py-4 text-sm text-muted">No recipes yet. Build one under Recipes &amp; meals to log home-cooked dishes accurately.</p>
        )}
      </section>
      <p className="flex items-center gap-1.5 text-2xs text-faint">
        <Sparkles className="size-3" /> Saved meals log straight away; recipes go into the list below.
      </p>
    </div>
  );
}
