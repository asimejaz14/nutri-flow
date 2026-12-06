"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MacroLine } from "@/components/food/macro-line";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { sumNutrients } from "@/lib/portion";
import { qk, useMealCategories } from "@/lib/queries";
import type { SavedMeal } from "@/lib/types";
import { draftNutrients, fromPlanItem, ItemListEditor, toItemIn, type DraftItem } from "./item-list-editor";

export function SavedMealEditor({ meal, open, onOpenChange }: { meal: SavedMeal | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const cats = useMealCategories();
  const [name, setName] = useState("");
  const [cat, setCat] = useState<number | null>(null);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName(meal?.name ?? "");
    setCat(meal?.meal_category_id ?? null);
    setItems((meal?.items ?? []).map(fromPlanItem));
  }, [open, meal]);

  const total = useMemo(() => sumNutrients(items.map(draftNutrients)), [items]);

  const save = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error("Name the meal.");
      if (!items.length) throw new Error("Add at least one food.");
      const body = { name: name.trim(), meal_category_id: cat, items: items.map(toItemIn) };
      return meal ? api.put(`/saved-meals/${meal.id}`, body) : api.post("/saved-meals", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.savedMeals });
      toast.success(meal ? "Meal updated" : "Meal saved");
      onOpenChange(false);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={meal ? "Edit saved meal" : "New saved meal"}
      description="A combination you eat often, logged in one tap."
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-3">
          {error ? (
            <p className="min-w-0 text-xs text-over" role="alert">
              {error}
            </p>
          ) : (
            <MacroLine n={total} />
          )}
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Save meal
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <Field label="Name">
            <Input autoFocus={!meal} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Desi breakfast — paratha, omelette, chai" />
          </Field>
          <Field label="Usually eaten as">
            <Select value={cat ?? ""} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Any meal</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ItemListEditor items={items} onChange={setItems} addLabel="Add food" emptyText="Add the foods in this meal with your usual portions." />
      </div>
    </Sheet>
  );
}
