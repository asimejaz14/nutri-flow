// Client mirror of backend unit resolution, for instant previews. The server remains the source of truth.
import type { Food, Nutrients } from "./types";
import { scaleN } from "./format";

const MASS: Record<string, number> = { g: 1, kg: 1000, mg: 0.001, oz: 28.349523125, lb: 453.59237 };
const VOLUME_ML: Record<string, number> = { ml: 1, l: 1000, tsp: 4.92892, tbsp: 14.7868, cup: 240, fl_oz: 29.5735 };

export function gramsFor(food: Pick<Food, "servings"> & { density_g_per_ml?: number | null }, quantity: number, unit: string): number | null {
  if (!(quantity > 0)) return null;
  if (unit in MASS) return quantity * MASS[unit];
  const s = food.servings.find((x) => x.name.toLowerCase() === unit.toLowerCase());
  if (s) return quantity * s.grams;
  if (unit in VOLUME_ML && food.density_g_per_ml) return quantity * VOLUME_ML[unit] * food.density_g_per_ml;
  return null;
}

export function nutrientsFor(food: Food & { density_g_per_ml?: number | null }, quantity: number, unit: string): { grams: number | null; n: Nutrients | null } {
  const g = gramsFor(food, quantity, unit);
  return { grams: g, n: g == null ? null : scaleN(food.per100, g / 100) };
}

export function defaultPortion(food: Food): { quantity: number; unit: string } {
  if (food.last_quantity && food.last_unit) return { quantity: food.last_quantity, unit: food.last_unit };
  const u = food.default_unit || "g";
  if (u === "g") return { quantity: 100, unit: "g" };
  return { quantity: 1, unit: u };
}

export const stepFor = (unit: string) => (unit === "g" || unit === "ml" ? 10 : unit === "kg" || unit === "l" ? 0.1 : unit === "oz" ? 1 : 0.5);
