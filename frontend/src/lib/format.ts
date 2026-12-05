import type { NutrientKey } from "./types";

/** Display rounding only. Internally the API keeps full precision. */
export function fmt(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  const v = Math.abs(value) < 0.05 && digits > 0 ? 0 : value;
  return v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function fmtNutrient(key: NutrientKey | string, value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  if (key === "energy_kcal") return fmt(value, 0);
  return fmt(value, Math.abs(value) < 10 ? 1 : 0);
}

export function fmtQty(q: number): string {
  if (Number.isInteger(q)) return String(q);
  const fractions: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾" };
  const whole = Math.floor(q);
  const frac = +(q - whole).toFixed(2);
  if (fractions[String(frac)]) return `${whole ? whole : ""}${fractions[String(frac)]}`;
  return fmt(q, 2);
}

export const NUTRIENTS: { key: NutrientKey; label: string; short: string; unit: string; color: string }[] = [
  { key: "energy_kcal", label: "Energy", short: "kcal", unit: "kcal", color: "var(--ink)" },
  { key: "protein_g", label: "Protein", short: "P", unit: "g", color: "var(--protein)" },
  { key: "carbs_g", label: "Carbs", short: "C", unit: "g", color: "var(--carbs)" },
  { key: "fat_g", label: "Fat", short: "F", unit: "g", color: "var(--fat)" },
  { key: "fiber_g", label: "Fiber", short: "Fi", unit: "g", color: "var(--fiber)" },
];

export function unitLabel(unit: string, qty: number): string {
  const generic = ["g", "kg", "mg", "ml", "l", "oz", "lb", "tsp", "tbsp", "fl_oz"];
  if (generic.includes(unit)) return unit === "fl_oz" ? "fl oz" : unit;
  if (qty === 1 || unit.includes("(")) return unit;
  if (/(s|sh|ch|x)$/.test(unit)) return `${unit}es`;
  return `${unit}s`;
}

export function portionText(qty: number, unit: string): string {
  const generic = ["g", "kg", "mg", "ml", "l", "oz", "lb"];
  return generic.includes(unit) ? `${fmt(qty, 1)} ${unit}` : `${fmtQty(qty)} ${unitLabel(unit, qty)}`;
}

/* -------- dates (local, no timezone conversion surprises) -------- */

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function dayLabel(iso: string): string {
  const today = todayISO();
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  if (iso === addDays(today, 1)) return "Tomorrow";
  return parseISODate(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

export function longDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

export function shortDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function timeLabel(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const WEEKDAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/* -------- units -------- */
export const KG_PER_LB = 0.45359237;
export function weightDisplay(kg: number | null | undefined, units: "metric" | "imperial" = "metric"): string {
  if (kg === null || kg === undefined) return "–";
  return units === "imperial" ? `${fmt(kg / KG_PER_LB, 1)} lb` : `${fmt(kg, 1)} kg`;
}
