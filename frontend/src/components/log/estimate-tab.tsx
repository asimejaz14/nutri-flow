"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export interface EstimateValue {
  name: string;
  energy_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  grams?: number | null;
}

const num = (s: string) => (s.trim() === "" ? 0 : Number(s));

export function EstimateTab({ initialName = "", onAdd }: { initialName?: string; onAdd: (e: EstimateValue) => void }) {
  const [f, setF] = useState({ name: initialName, kcal: "", p: "", c: "", fat: "", g: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const kcal = num(f.kcal);
  const fromMacros = num(f.p) * 4 + num(f.c) * 4 + num(f.fat) * 9;
  const valid = f.name.trim() && Number.isFinite(kcal) && (kcal > 0 || fromMacros > 0);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onAdd({
          name: f.name.trim(),
          energy_kcal: kcal || Math.round(fromMacros),
          protein_g: num(f.p),
          carbs_g: num(f.c),
          fat_g: num(f.fat),
          grams: f.g ? num(f.g) : null,
        });
        setF({ name: "", kcal: "", p: "", c: "", fat: "", g: "" });
      }}
    >
      <p className="text-sm text-muted">
        Eating out or at a friend&apos;s? A rough number beats no number. Estimates are marked so you can tell them apart later, and you can save one as a food.
      </p>
      <Field label="What did you eat?">
        <Input value={f.name} onChange={set("name")} placeholder="e.g. Wedding biryani, one plate" autoFocus={!initialName} />
      </Field>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Energy" hint={!f.kcal && fromMacros > 0 ? `≈ ${Math.round(fromMacros)} from macros` : undefined}>
          <Input inputMode="decimal" type="number" min={0} value={f.kcal} onChange={set("kcal")} suffix="kcal" autoFocus={!!initialName} />
        </Field>
        <Field label="Protein">
          <Input inputMode="decimal" type="number" min={0} value={f.p} onChange={set("p")} suffix="g" />
        </Field>
        <Field label="Carbs">
          <Input inputMode="decimal" type="number" min={0} value={f.c} onChange={set("c")} suffix="g" />
        </Field>
        <Field label="Fat">
          <Input inputMode="decimal" type="number" min={0} value={f.fat} onChange={set("fat")} suffix="g" />
        </Field>
      </div>
      <Field label="Portion weight (optional)" className="max-w-[12rem]">
        <Input inputMode="decimal" type="number" min={0} value={f.g} onChange={set("g")} suffix="g" />
      </Field>
      <Button type="submit" variant="secondary" disabled={!valid} className="self-start">
        Add estimate
      </Button>
    </form>
  );
}
