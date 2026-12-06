"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MacroLine } from "@/components/food/macro-line";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { fmt } from "@/lib/format";
import { sumNutrients } from "@/lib/portion";
import type { Nutrients, Recipe } from "@/lib/types";
import { draftGrams, draftNutrients, fromPlanItem, ItemListEditor, toItemIn, type DraftItem } from "./item-list-editor";

const scale = (n: Nutrients, f: number) => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Number(v) * f])) as Nutrients;

export function RecipeEditor({ id, open, onOpenChange }: { id: number | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const existing = useQuery({ queryKey: ["recipe", id], queryFn: () => api.get<Recipe>(`/recipes/${id}`), enabled: open && id !== null });
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [instructions, setInstructions] = useState("");
  const [servings, setServings] = useState("4");
  const [cooked, setCooked] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (id === null) {
      setName("");
      setDesc("");
      setInstructions("");
      setServings("4");
      setCooked("");
      setItems([]);
    } else if (existing.data) {
      const r = existing.data;
      setName(r.name);
      setDesc(r.description ?? "");
      setInstructions(r.instructions ?? "");
      setServings(String(Number(r.servings)));
      setCooked(r.cooked_weight_g ? String(Number(r.cooked_weight_g)) : "");
      setItems((r.ingredients ?? []).map(fromPlanItem));
    }
  }, [open, id, existing.data]);

  const calc = useMemo(() => {
    const total = sumNutrients(items.map(draftNutrients));
    const raw = items.reduce((s, d) => s + draftGrams(d), 0);
    const finalW = Number(cooked) > 0 ? Number(cooked) : raw;
    const sv = Number(servings) > 0 ? Number(servings) : 1;
    return { total, raw, finalW, perServing: scale(total, 1 / sv), per100: finalW > 0 ? scale(total, 100 / finalW) : null, servingW: finalW / sv };
  }, [items, cooked, servings]);

  const save = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error("Name the recipe.");
      if (!(Number(servings) > 0)) throw new Error("Servings must be more than zero.");
      const body = {
        name: name.trim(),
        description: desc.trim() || null,
        instructions: instructions.trim() || null,
        servings: Number(servings),
        cooked_weight_g: Number(cooked) > 0 ? Number(cooked) : null,
        ingredients: items.map(toItemIn),
      };
      return id === null ? api.post<Recipe>("/recipes", body) : api.put<Recipe>(`/recipes/${id}`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipes"] });
      qc.invalidateQueries({ queryKey: ["recipe", id] });
      qc.invalidateQueries({ queryKey: ["day"] });
      toast.success(id === null ? "Recipe saved" : "Recipe updated");
      onOpenChange(false);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const usage = existing.data?.usage;
  const usedIn = usage ? usage.plans + usage.saved_meals : 0;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={id === null ? "New recipe" : "Edit recipe"}
      description={usedIn ? `Used in ${usedIn} plan or saved-meal item${usedIn === 1 ? "" : "s"}; they'll use the new values. Logged meals keep theirs.` : "Cook once, log by the serving or by the gram."}
      size="xl"
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-xs text-over" role="alert">
            {error}
          </p>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Save recipe
          </Button>
        </div>
      }
    >
      {id !== null && existing.isPending ? (
        <Skeleton className="h-80" />
      ) : (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="flex flex-col gap-5">
            <Field label="Name">
              <Input autoFocus={id === null} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ammi's chicken karahi" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Servings it makes">
                <Input type="number" inputMode="decimal" min={0.25} step="0.5" value={servings} onChange={(e) => setServings(e.target.value)} />
              </Field>
              <Field label="Cooked weight (optional)" hint="Weigh the pot minus the pot. Makes per-gram logging accurate.">
                <Input type="number" inputMode="decimal" value={cooked} onChange={(e) => setCooked(e.target.value)} suffix="g" />
              </Field>
            </div>
            <section>
              <h3 className="mb-2 text-sm font-bold">Ingredients</h3>
              <ItemListEditor items={items} onChange={setItems} emptyText="Add the raw ingredients with their weights before cooking — oil and ghee included." />
            </section>
            <Field label="Notes (optional)">
              <Textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
            </Field>
            <Field label="Method (optional)">
              <Textarea rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </Field>
          </div>
          <aside className="md:sticky md:top-0 md:self-start">
            <div className="rounded-block border border-line bg-surface-2 p-4">
              <p className="text-xs font-semibold text-muted">Per serving</p>
              <p className="tnum mt-1 text-xl font-extrabold tracking-tight">
                {fmt(calc.perServing.energy_kcal)} <span className="text-sm font-semibold text-muted">kcal</span>
              </p>
              <MacroLine n={calc.perServing} kcal={false} className="mt-1" />
              <p className="tnum mt-1 text-2xs text-muted">≈ {fmt(calc.servingW)} g per serving</p>
              <dl className="tnum mt-4 space-y-1.5 border-t border-line pt-3 text-xs">
                <div className="flex justify-between">
                  <dt className="text-muted">Whole recipe</dt>
                  <dd className="font-semibold">{fmt(calc.total.energy_kcal)} kcal</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Per 100 g</dt>
                  <dd className="font-semibold">{calc.per100 ? `${fmt(calc.per100.energy_kcal)} kcal` : "–"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Ingredients weigh</dt>
                  <dd>{fmt(calc.raw)} g</dd>
                </div>
                {Number(cooked) > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-muted">Cooking changed weight</dt>
                    <dd>
                      {calc.raw > 0 ? `${calc.finalW >= calc.raw ? "+" : "−"}${fmt((Math.abs(calc.finalW - calc.raw) / calc.raw) * 100)}%` : "–"}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </aside>
        </div>
      )}
    </Sheet>
  );
}
