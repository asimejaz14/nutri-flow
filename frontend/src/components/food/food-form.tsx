"use client";
import { Plus, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { kcal } from "@/lib/format";
import { PREP_LABEL } from "@/lib/format";
import { useFoodCategories } from "@/lib/queries";
import type { FoodFull } from "@/lib/types";

export type FoodDraft = {
  name: string; brand: string; description: string; category_id: string; preparation: string; nutrient_basis: string;
  kcal: string; protein_g: string; carbs_g: string; fat_g: string; fiber_g: string; sugar_g: string; sodium_mg: string;
  density_g_per_ml: string; aliases: string; servings: { name: string; grams: string }[]; confidence: string; source_ref: string; data_quality: string;
};

export const foodDraft = (f?: FoodFull | null, name = ""): FoodDraft => ({
  name: f?.name ?? name, brand: f?.brand ?? "", description: f?.description ?? "", category_id: f?.category_id ? String(f.category_id) : "",
  preparation: f?.preparation ?? "raw", nutrient_basis: f?.nutrient_basis ?? "as_sold",
  kcal: f ? String(+f.per100.kcal.toFixed(2)) : "", protein_g: f ? String(+f.per100.protein_g.toFixed(2)) : "", carbs_g: f ? String(+f.per100.carbs_g.toFixed(2)) : "",
  fat_g: f ? String(+f.per100.fat_g.toFixed(2)) : "", fiber_g: f ? String(+f.per100.fiber_g.toFixed(2)) : "0", sugar_g: f && f.per100.sugar_g ? String(+f.per100.sugar_g.toFixed(2)) : "",
  sodium_mg: f?.per100.extra?.sodium_mg != null ? String(f.per100.extra.sodium_mg) : "",
  density_g_per_ml: f?.density_g_per_ml ? String(f.density_g_per_ml) : "", aliases: f?.aliases.join(", ") ?? "",
  servings: f?.servings.map((s) => ({ name: s.name, grams: String(s.grams) })) ?? [], confidence: f?.confidence ?? "medium",
  source_ref: f?.source_ref ?? "", data_quality: f?.data_quality === "estimate" ? "estimate" : "user",
});

export function draftErrors(d: FoodDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = "Name is required";
  for (const k of ["kcal", "protein_g", "carbs_g", "fat_g"] as const) if (d[k] === "" || Number(d[k]) < 0) e[k] = "Required";
  const p = Number(d.protein_g), c = Number(d.carbs_g), f = Number(d.fat_g);
  if (p + c + f > 100.5) e.macros = "Protein + carbs + fat can't exceed 100 g per 100 g";
  if (Number(d.fiber_g) > c) e.fiber_g = "Fibre can't exceed carbs";
  if (d.sugar_g && Number(d.sugar_g) > c) e.sugar_g = "Sugar can't exceed carbs";
  if (Number(d.kcal) > 950) e.kcal = "Over 950 kcal/100 g isn't possible";
  d.servings.forEach((s, i) => { if (!s.name.trim() || !(Number(s.grams) > 0)) e[`s${i}`] = "Name and grams required"; });
  return e;
}

export function draftPayload(d: FoodDraft) {
  return {
    name: d.name.trim(), brand: d.brand || null, description: d.description || null, category_id: d.category_id ? Number(d.category_id) : null,
    preparation: d.preparation, nutrient_basis: d.nutrient_basis, kcal: Number(d.kcal), protein_g: Number(d.protein_g), carbs_g: Number(d.carbs_g),
    fat_g: Number(d.fat_g), fiber_g: Number(d.fiber_g || 0), sugar_g: d.sugar_g === "" ? null : Number(d.sugar_g),
    density_g_per_ml: d.density_g_per_ml ? Number(d.density_g_per_ml) : null,
    aliases: d.aliases.split(",").map((s) => s.trim()).filter(Boolean),
    servings: d.servings.map((s) => ({ name: s.name.trim().toLowerCase(), grams: Number(s.grams) })),
    default_unit: d.servings[0]?.name.trim().toLowerCase() || "g", confidence: d.confidence, source_ref: d.source_ref || null, data_quality: d.data_quality,
    extra_nutrients: { sodium_mg: d.sodium_mg === "" ? null : Number(d.sodium_mg) },
  };
}

export function FoodForm({ value, onChange, showErrors }: { value: FoodDraft; onChange: (d: FoodDraft) => void; showErrors: boolean }) {
  const cats = useFoodCategories();
  const errs = showErrors ? draftErrors(value) : {};
  const set = (k: keyof FoodDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  const atwater = Number(value.protein_g) * 4 + Number(value.carbs_g) * 4 + Number(value.fat_g) * 9;
  const [unitHint] = useState("e.g. piece, slice, cup, bowl");
  return (
    <div className="flex flex-col gap-8">
      <section className="grid sm:grid-cols-2 gap-4">
        <Field label="Name" error={errs.name} className="sm:col-span-2"><Input value={value.name} onChange={set("name")} invalid={!!errs.name} placeholder="Chicken karahi (home)" /></Field>
        <Field label="Category"><Select value={value.category_id} onChange={set("category_id")}><option value="">Uncategorised</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Brand" optional><Input value={value.brand} onChange={set("brand")} /></Field>
        <Field label="Preparation" hint="Create separate foods where nutrition differs (raw vs cooked).">
          <Select value={value.preparation} onChange={set("preparation")}>{Object.entries(PREP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Values refer to" hint="Raw or cooked weight matters — rice triples in weight when cooked.">
          <Select value={value.nutrient_basis} onChange={set("nutrient_basis")}><option value="raw">Raw weight</option><option value="cooked">Cooked weight</option><option value="as_sold">As sold / as eaten</option></Select>
        </Field>
        <Field label="Also known as" optional hint="Comma-separated. Used by search and “Describe a meal”." className="sm:col-span-2"><Input value={value.aliases} onChange={set("aliases")} placeholder="karahi, murgh karahi" /></Field>
      </section>

      <section>
        <div className="flex items-baseline justify-between mb-3">
          <h3 className="text-[14px] font-semibold">Nutrition per 100 g</h3>
          {value.kcal && atwater > 0 && Math.abs(atwater - Number(value.kcal)) > Math.max(25, Number(value.kcal) * 0.15) && (
            <span className="text-[12px] text-ink-3 num">Macros suggest ≈ {kcal(atwater)} kcal</span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Energy" error={errs.kcal}><Input inputMode="decimal" type="number" suffix="kcal" value={value.kcal} onChange={set("kcal")} invalid={!!errs.kcal} /></Field>
          <Field label="Protein" error={errs.protein_g}><Input inputMode="decimal" type="number" suffix="g" value={value.protein_g} onChange={set("protein_g")} invalid={!!errs.protein_g || !!errs.macros} /></Field>
          <Field label="Carbs" error={errs.carbs_g}><Input inputMode="decimal" type="number" suffix="g" value={value.carbs_g} onChange={set("carbs_g")} invalid={!!errs.carbs_g || !!errs.macros} /></Field>
          <Field label="Fat" error={errs.fat_g}><Input inputMode="decimal" type="number" suffix="g" value={value.fat_g} onChange={set("fat_g")} invalid={!!errs.fat_g || !!errs.macros} /></Field>
          <Field label="Fibre" error={errs.fiber_g}><Input inputMode="decimal" type="number" suffix="g" value={value.fiber_g} onChange={set("fiber_g")} /></Field>
          <Field label="Sugar" optional error={errs.sugar_g}><Input inputMode="decimal" type="number" suffix="g" value={value.sugar_g} onChange={set("sugar_g")} /></Field>
          <Field label="Sodium" optional><Input inputMode="decimal" type="number" suffix="mg" value={value.sodium_mg} onChange={set("sodium_mg")} /></Field>
        </div>
        {errs.macros && <p className="text-[12px] text-danger mt-2">{errs.macros}</p>}
      </section>

      <section>
        <h3 className="text-[14px] font-semibold">Serving units</h3>
        <p className="text-[12px] text-ink-3 mt-1 mb-3">Grams always work. Add the units you actually use ({unitHint}). The first one becomes the default.</p>
        <div className="flex flex-col gap-2">
          {value.servings.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_140px_auto] gap-2 items-start">
              <Input aria-label="Unit name" placeholder="piece" value={s.name} invalid={!!errs[`s${i}`]} onChange={(e) => onChange({ ...value, servings: value.servings.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input aria-label="Grams per unit" inputMode="decimal" type="number" suffix="g" value={s.grams} invalid={!!errs[`s${i}`]} onChange={(e) => onChange({ ...value, servings: value.servings.map((x, j) => (j === i ? { ...x, grams: e.target.value } : x)) })} />
              <Button size="icon" variant="ghost" aria-label="Remove unit" onClick={() => onChange({ ...value, servings: value.servings.filter((_, j) => j !== i) })}><Trash size={15} /></Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" className="self-start" onClick={() => onChange({ ...value, servings: [...value.servings, { name: "", grams: "" }] })}><Plus size={14} weight="bold" />Add unit</Button>
        </div>
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <Field label="Density" optional hint="g per ml. Needed to log this food in ml, cups or spoons. NutriLoop never assumes 1 ml = 1 g.">
            <Input inputMode="decimal" type="number" step="0.01" suffix="g/ml" value={value.density_g_per_ml} onChange={set("density_g_per_ml")} />
          </Field>
        </div>
      </section>

      <section className="grid sm:grid-cols-3 gap-4">
        <Field label="Data quality"><Select value={value.data_quality} onChange={set("data_quality")}><option value="user">Measured / from label</option><option value="estimate">Estimate</option></Select></Field>
        <Field label="Confidence"><Select value={value.confidence} onChange={set("confidence")}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
        <Field label="Source" optional><Input value={value.source_ref} onChange={set("source_ref")} placeholder="Package label" /></Field>
        <Field label="Notes" optional className="sm:col-span-3"><Textarea rows={2} value={value.description} onChange={set("description")} /></Field>
      </section>
    </div>
  );
}
