"use client";

import { useMemo } from "react";
import { Select } from "@/components/ui/field";
import { Stepper } from "@/components/ui/misc";
import { fmt } from "@/lib/format";
import { gramsFor, nutrientsFor, unitChoices } from "@/lib/portion";
import type { Food, Nutrients } from "@/lib/types";
import { MacroLine } from "./macro-line";

export interface Portion {
  quantity: number;
  unit: string;
  serving_unit_id: number | null;
}

export function PortionEditor({ food, value, onChange }: { food: Food; value: Portion; onChange: (p: Portion) => void }) {
  const choices = useMemo(() => unitChoices(food), [food]);
  const current = choices.find((c) => (value.serving_unit_id ? c.serving_unit_id === value.serving_unit_id : c.unit === value.unit)) ?? choices[0];
  const grams = gramsFor(food, value.quantity, value.unit, value.serving_unit_id);
  const n: Nutrients = nutrientsFor(food, grams);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Stepper label="Quantity" value={value.quantity} step={current?.step ?? 1} onChange={(q) => onChange({ ...value, quantity: q })} />
        <Select
          aria-label="Unit"
          wrapperClassName="min-w-[9rem] flex-1"
          value={current ? `${current.serving_unit_id ?? ""}|${current.unit}` : ""}
          onChange={(e) => {
            const [sid, unit] = e.target.value.split("|");
            const next = choices.find((c) => c.unit === unit && String(c.serving_unit_id ?? "") === sid)!;
            // keep roughly the same amount of food when switching units
            const g = grams ?? next.gramsPerUnit;
            const raw = g / next.gramsPerUnit;
            const q = next.unit === "g" || next.unit === "ml" ? Math.round(raw) : Math.max(0.25, Math.round(raw * 4) / 4);
            onChange({ quantity: q, unit: next.unit, serving_unit_id: next.serving_unit_id });
          }}
        >
          {choices.map((c) => (
            <option key={`${c.serving_unit_id ?? ""}|${c.unit}`} value={`${c.serving_unit_id ?? ""}|${c.unit}`}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex items-center justify-between gap-2">
        <MacroLine n={n} />
        <span className="tnum text-2xs text-faint">{grams ? `${fmt(grams, 0)} g` : "Enter an amount"}</span>
      </div>
    </div>
  );
}
