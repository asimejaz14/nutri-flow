"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmt } from "@/lib/format";
import { useFoodCategories } from "@/lib/queries";
import type { Food } from "@/lib/types";

type Mode = "100g" | "serving";
interface ServingRow {
  id?: number;
  name: string;
  grams: string;
  is_default: boolean;
}
const NKEYS = [
  { k: "energy_kcal", label: "Energy", unit: "kcal" },
  { k: "protein_g", label: "Protein", unit: "g" },
  { k: "carbs_g", label: "Carbs (total)", unit: "g" },
  { k: "fat_g", label: "Fat", unit: "g" },
  { k: "fiber_g", label: "Fiber", unit: "g" },
  { k: "sugar_g", label: "Sugar", unit: "g" },
] as const;
type NKey = (typeof NKEYS)[number]["k"];

const PREPS = ["raw", "cooked", "boiled", "grilled", "fried", "baked", "roasted", "steamed", "dried", "prepared", "as_sold"];
const BASES = [
  { v: "raw_weight", l: "Raw weight" },
  { v: "cooked_weight", l: "Cooked weight" },
  { v: "as_sold", l: "As sold (packaged)" },
  { v: "prepared", l: "Prepared dish" },
];

/** Create or edit a food you own. Values are stored per 100 g; per-serving entry is converted on save. */
export function FoodFormSheet({ open, onOpenChange, food, onSaved, initialName }: { open: boolean; onOpenChange: (o: boolean) => void; food?: Food | null; onSaved?: (f: Food) => void; initialName?: string }) {
  const cats = useFoodCategories();
  const qc = useQueryClient();
  const [f, setF] = useState(() => blank());
  const [mode, setMode] = useState<Mode>("100g");
  const [perServingG, setPerServingG] = useState("");
  const [servings, setServings] = useState<ServingRow[]>([]);
  const [aliases, setAliases] = useState("");
  const [error, setError] = useState<string | null>(null);

  function blank() {
    return { name: "", brand: "", description: "", category_id: "" as string, preparation: "raw", nutrition_basis: "raw_weight", density: "", source_note: "", confidence: "estimate", n: Object.fromEntries(NKEYS.map((x) => [x.k, ""])) as Record<NKey, string> };
  }

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode("100g");
    setPerServingG("");
    if (food) {
      setF({
        name: food.name,
        brand: food.brand ?? "",
        description: food.description ?? "",
        category_id: food.category_id ? String(food.category_id) : "",
        preparation: food.preparation,
        nutrition_basis: food.nutrition_basis,
        density: food.density_g_per_ml ? String(food.density_g_per_ml) : "",
        source_note: food.source_note ?? "",
        confidence: food.confidence === "calculated" ? "estimate" : food.confidence,
        n: Object.fromEntries(NKEYS.map((x) => [x.k, String(Number(food.per_100g[x.k]))])) as Record<NKey, string>,
      });
      setServings(food.servings.map((s) => ({ id: s.id, name: s.name, grams: String(Number(s.grams)), is_default: s.is_default })));
      setAliases(food.aliases.join(", "));
    } else {
      setF({ ...blank(), name: initialName ?? "" });
      setServings([]);
      setAliases("");
    }
  }, [open, food, initialName]);

  const factor = mode === "serving" ? 100 / (Number(perServingG) || NaN) : 1;
  const per100 = Object.fromEntries(NKEYS.map((x) => [x.k, (Number(f.n[x.k]) || 0) * factor])) as Record<NKey, number>;
  const atwater = per100.protein_g * 4 + per100.carbs_g * 4 + per100.fat_g * 9;
  const mismatch = per100.energy_kcal > 0 && Math.abs(atwater - per100.energy_kcal) > Math.max(20, per100.energy_kcal * 0.2);

  const save = useMutation({
    mutationFn: () => {
      if (!f.name.trim()) throw new Error("Give the food a name.");
      if (mode === "serving" && !(Number(perServingG) > 0)) throw new Error("Enter the serving weight in grams.");
      if (per100.energy_kcal > 950) throw new Error("That's more than 950 kcal per 100 g — check the numbers or the serving size.");
      for (const k of ["protein_g", "carbs_g", "fat_g"] as const) if (per100[k] > 100) throw new Error("A macro can't exceed 100 g per 100 g. Check the serving size.");
      const extraServing = mode === "serving" && !servings.some((s) => Math.abs(Number(s.grams) - Number(perServingG)) < 0.01) ? [{ name: "serving", grams: Number(perServingG), is_default: servings.length === 0 }] : [];
      const body = {
        name: f.name.trim(),
        brand: f.brand.trim() || null,
        description: f.description.trim() || null,
        category_id: f.category_id ? Number(f.category_id) : null,
        preparation: f.preparation,
        nutrition_basis: f.nutrition_basis,
        ...Object.fromEntries(NKEYS.map((x) => [x.k, Math.round(per100[x.k] * 10000) / 10000])),
        density_g_per_ml: f.density ? Number(f.density) : null,
        source_note: f.source_note.trim() || null,
        confidence: f.confidence,
        aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean),
        servings: [...servings.filter((s) => s.name.trim() && Number(s.grams) > 0).map((s) => ({ id: s.id, name: s.name.trim(), grams: Number(s.grams), is_default: s.is_default })), ...extraServing],
      };
      return food ? api.put<Food>(`/foods/${food.id}`, body) : api.post<Food>("/foods", body);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["foods"] });
      qc.invalidateQueries({ queryKey: ["food", saved.id] });
      toast.success(food ? "Food updated" : "Food created");
      onSaved?.(saved);
      onOpenChange(false);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const setN = (k: NKey, v: string) => setF((s) => ({ ...s, n: { ...s.n, [k]: v } }));

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={food ? `Edit ${food.name}` : "New food"}
      description={food ? "Past journal entries keep the values they were logged with." : "Your foods are private to your account."}
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-xs text-over" role="alert">
            {error}
          </p>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {food ? "Save changes" : "Create food"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            <Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Shan masala oats" />
          </Field>
          <Field label="Brand (optional)">
            <Input value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} />
          </Field>
          <Field label="Category">
            <Select value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
              <option value="">Uncategorised</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Preparation">
            <Select value={f.preparation} onChange={(e) => setF({ ...f, preparation: e.target.value })}>
              {PREPS.map((p) => (
                <option key={p} value={p}>
                  {p === "as_sold" ? "As sold" : p[0].toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Values describe" hint="Raw and cooked weights differ a lot for rice, meat and lentils.">
            <Select value={f.nutrition_basis} onChange={(e) => setF({ ...f, nutrition_basis: e.target.value })}>
              {BASES.map((b) => (
                <option key={b.v} value={b.v}>
                  {b.l}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Nutrition</h3>
            <Segmented
              size="sm"
              label="Enter values"
              value={mode}
              onChange={setMode}
              options={[
                { value: "100g", label: "Per 100 g" },
                { value: "serving", label: "Per serving" },
              ]}
            />
          </div>
          {mode === "serving" ? (
            <Field label="Serving weight" className="mb-3 max-w-[12rem]" hint="From the label, e.g. “per 30 g”.">
              <Input type="number" inputMode="decimal" value={perServingG} onChange={(e) => setPerServingG(e.target.value)} suffix="g" />
            </Field>
          ) : null}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {NKEYS.map((x) => (
              <Field key={x.k} label={x.label}>
                <Input type="number" inputMode="decimal" min={0} value={f.n[x.k]} onChange={(e) => setN(x.k, e.target.value)} suffix={x.unit} />
              </Field>
            ))}
          </div>
          <p className={`mt-2 text-2xs ${mismatch ? "font-semibold text-warn" : "text-muted"}`}>
            {mode === "serving" && Number(perServingG) > 0 ? `Stored as ${fmt(per100.energy_kcal)} kcal per 100 g. ` : ""}
            Protein, carbs and fat add up to about {fmt(atwater)} kcal{mismatch ? " — that's far from the energy value. Fiber-rich or alcoholic foods can differ; otherwise check for a typo." : "."}
          </p>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">Servings</h3>
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setServings([...servings, { name: "", grams: "", is_default: servings.length === 0 }])}>
              Add serving
            </Button>
          </div>
          {servings.length ? (
            <ul className="flex flex-col gap-2">
              {servings.map((s, i) => (
                <li key={s.id ?? `n${i}`} className="flex items-center gap-2">
                  <Input aria-label="Serving name" placeholder="e.g. piece, cup, bowl" value={s.name} onChange={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <Input aria-label="Grams" type="number" inputMode="decimal" className="w-28" value={s.grams} onChange={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, grams: e.target.value } : x)))} suffix="g" />
                  <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                    <input type="radio" name="default-serving" checked={s.is_default} onChange={() => setServings(servings.map((x, j) => ({ ...x, is_default: j === i })))} className="accent-[var(--accent)]" />
                    Default
                  </label>
                  <button aria-label="Remove serving" onClick={() => setServings(servings.filter((_, j) => j !== i))} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-over-soft hover:text-over">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted">Without servings, log this food in grams. Add “piece”, “cup” or “bowl” to log it the way you eat it.</p>
          )}
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Other names" hint="Comma-separated. Helps search and typed entries — e.g. roti, chapati, phulka." className="sm:col-span-2">
            <Input value={aliases} onChange={(e) => setAliases(e.target.value)} />
          </Field>
          <Field label="Density (optional)" hint="Grams per ml — lets you log in cups and spoons.">
            <Input type="number" inputMode="decimal" step="0.01" value={f.density} onChange={(e) => setF({ ...f, density: e.target.value })} suffix="g/ml" />
          </Field>
          <Field label="How sure are these numbers?">
            <Select value={f.confidence} onChange={(e) => setF({ ...f, confidence: e.target.value })}>
              <option value="verified">Verified — from a label or measured</option>
              <option value="reference">Reference — from a published table</option>
              <option value="estimate">Estimate — my best guess</option>
            </Select>
          </Field>
          <Field label="Source note" className="sm:col-span-2">
            <Textarea rows={2} value={f.source_note} onChange={(e) => setF({ ...f, source_note: e.target.value })} placeholder="e.g. Nutrition label, 2026 pack" />
          </Field>
        </div>
      </div>
    </Sheet>
  );
}
