// Display formatting. All maths stays unrounded; rounding happens only here.
import type { Nutrients } from "./types";

export const kcal = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString());
export const grams = (v: number | null | undefined, digits = 1) => {
  if (v == null) return "—";
  const r = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10 ** digits) / 10 ** digits;
  return r.toLocaleString(undefined, { maximumFractionDigits: digits });
};
export const signed = (v: number, fmt: (n: number) => string = (n) => grams(n)) =>
  `${v > 0.05 ? "+" : v < -0.05 ? "−" : "±"}${fmt(Math.abs(v))}`;

export const qty = (q: number) => (Number.isInteger(q) ? String(q) : q.toLocaleString(undefined, { maximumFractionDigits: 2 }));

const UNIT_LABEL: Record<string, [string, string]> = {
  g: ["g", "g"], kg: ["kg", "kg"], ml: ["ml", "ml"], l: ["l", "l"], oz: ["oz", "oz"],
  piece: ["piece", "pieces"], slice: ["slice", "slices"], cup: ["cup", "cups"], bowl: ["bowl", "bowls"],
  plate: ["plate", "plates"], serving: ["serving", "servings"], tbsp: ["tbsp", "tbsp"], tsp: ["tsp", "tsp"],
  glass: ["glass", "glasses"], scoop: ["scoop", "scoops"], handful: ["handful", "handfuls"], can: ["can", "cans"],
  packet: ["packet", "packets"], pinch: ["pinch", "pinches"],
};
export const unitLabel = (u: string, q = 1) => {
  const l = UNIT_LABEL[u];
  return l ? l[q === 1 ? 0 : 1] : u;
};
export const portion = (q: number, u: string) => (["g", "kg", "ml", "l", "oz"].includes(u) ? `${qty(q)} ${u}` : `${qty(q)} ${unitLabel(u, q)}`);

export const pct = (part: number, whole: number | null | undefined) => (whole ? Math.max(0, part / whole) : 0);

export const MACROS = [
  { key: "protein_g", label: "Protein", short: "P", color: "var(--protein)" },
  { key: "carbs_g", label: "Carbs", short: "C", color: "var(--carbs)" },
  { key: "fat_g", label: "Fat", short: "F", color: "var(--fat)" },
  { key: "fiber_g", label: "Fibre", short: "Fb", color: "var(--fiber)" },
] as const;
export type MacroKey = (typeof MACROS)[number]["key"];

export const emptyNutrients = (): Nutrients => ({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0 });
export const addN = (a: Nutrients, b: Nutrients): Nutrients => ({
  kcal: a.kcal + b.kcal, protein_g: a.protein_g + b.protein_g, carbs_g: a.carbs_g + b.carbs_g,
  fat_g: a.fat_g + b.fat_g, fiber_g: a.fiber_g + b.fiber_g, sugar_g: (a.sugar_g ?? 0) + (b.sugar_g ?? 0),
});
export const scaleN = (a: Nutrients, f: number): Nutrients => ({
  kcal: a.kcal * f, protein_g: a.protein_g * f, carbs_g: a.carbs_g * f, fat_g: a.fat_g * f, fiber_g: a.fiber_g * f, sugar_g: (a.sugar_g ?? 0) * f,
});

export const QUALITY_LABEL: Record<string, string> = { reference: "Reference", estimate: "Estimate", user: "Custom" };
export const PREP_LABEL: Record<string, string> = {
  raw: "Raw", cooked: "Cooked", boiled: "Boiled", grilled: "Grilled", fried: "Fried", baked: "Baked", roasted: "Roasted",
  steamed: "Steamed", dried: "Dried", prepared: "Prepared", other: "Other",
};
export const GOAL_LABEL = { muscle_gain: "Muscle gain", fat_loss: "Fat loss", maintenance: "Maintenance" } as const;
export const ACTIVITY_LABEL = {
  sedentary: "Sedentary", light: "Lightly active", moderate: "Moderately active", active: "Very active", very_active: "Athlete",
} as const;
