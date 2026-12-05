import type { Food, Nutrients, NutrientKey } from "./types";

/** Client-side portion maths mirrors the API so previews are instant; the API remains authoritative. */
const MASS: Record<string, number> = { g: 1, kg: 1000, oz: 28.349523125, lb: 453.59237 };
const VOLUME: Record<string, number> = { ml: 1, l: 1000, tsp: 4.92892159375, tbsp: 14.78676478125, cup: 240, fl_oz: 29.5735295625 };

export interface UnitChoice {
  unit: string;
  label: string;
  serving_unit_id: number | null;
  gramsPerUnit: number;
  step: number;
}

export function unitChoices(food: Food): UnitChoice[] {
  const out: UnitChoice[] = food.servings
    .slice()
    .sort((a, b) => Number(b.is_default) - Number(a.is_default))
    .map((s) => ({ unit: s.name, label: `${s.name} (${round(s.grams)} g)`, serving_unit_id: s.id, gramsPerUnit: Number(s.grams), step: 0.5 }));
  const names = new Set(out.map((u) => u.unit.toLowerCase()));
  out.push({ unit: "g", label: "grams", serving_unit_id: null, gramsPerUnit: 1, step: 10 });
  if (!names.has("oz")) out.push({ unit: "oz", label: "oz", serving_unit_id: null, gramsPerUnit: MASS.oz, step: 0.5 });
  if (food.density_g_per_ml) {
    for (const u of ["ml", "cup", "tbsp", "tsp"]) {
      if (!names.has(u)) out.push({ unit: u, label: u, serving_unit_id: null, gramsPerUnit: VOLUME[u] * Number(food.density_g_per_ml), step: u === "ml" ? 25 : 0.5 });
    }
  }
  return out;
}

export function defaultPortion(food: Food): { quantity: number; unit: string; serving_unit_id: number | null } {
  if (food.last_portion) {
    const s = food.servings.find((x) => x.name === food.last_portion!.unit);
    return { quantity: Number(food.last_portion.quantity), unit: food.last_portion.unit, serving_unit_id: s?.id ?? null };
  }
  const d = food.servings.find((s) => s.is_default) ?? food.servings[0];
  if (d) return { quantity: 1, unit: d.name, serving_unit_id: d.id };
  return { quantity: 100, unit: "g", serving_unit_id: null };
}

export function gramsFor(food: Food, quantity: number, unit: string, serving_unit_id?: number | null): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const s = food.servings.find((x) => (serving_unit_id ? x.id === serving_unit_id : x.name.toLowerCase() === unit.toLowerCase()));
  if (s) return quantity * Number(s.grams);
  if (MASS[unit]) return quantity * MASS[unit];
  if (VOLUME[unit] && food.density_g_per_ml) return quantity * VOLUME[unit] * Number(food.density_g_per_ml);
  return null;
}

const KEYS: NutrientKey[] = ["energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g"];

export function nutrientsFor(food: Food, grams: number | null): Nutrients {
  const f = (grams ?? 0) / 100;
  return Object.fromEntries(KEYS.map((k) => [k, Number(food.per_100g[k]) * f])) as Nutrients;
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  const out = Object.fromEntries(KEYS.map((k) => [k, 0])) as Nutrients;
  for (const n of list) for (const k of KEYS) out[k] += Number(n[k] ?? 0);
  return out;
}

export const zeroNutrients = (): Nutrients => sumNutrients([]);

function round(n: number) {
  return Math.round(Number(n) * 10) / 10;
}
