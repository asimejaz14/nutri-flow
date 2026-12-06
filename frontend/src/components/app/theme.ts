import type { ThemePrefs } from "@/lib/types";

export const ACCENTS = [
  { id: "saffron", label: "Saffron", swatch: "oklch(0.82 0.15 78)" },
  { id: "lime", label: "Lime", swatch: "oklch(0.86 0.17 125)" },
  { id: "coral", label: "Coral", swatch: "oklch(0.72 0.16 32)" },
  { id: "leaf", label: "Leaf", swatch: "oklch(0.5 0.1 158)" },
  { id: "iris", label: "Iris", swatch: "oklch(0.6 0.15 280)" },
  { id: "graphite", label: "Graphite", swatch: "oklch(0.25 0.01 80)" },
] as const;

export function applyTheme(p: ThemePrefs) {
  const r = document.documentElement;
  const mode = p.mode ?? "system";
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  r.dataset.theme = dark ? "dark" : "light";
  r.dataset.accent = ACCENTS.some((a) => a.id === p.accent) ? p.accent! : "saffron";
  r.dataset.density = p.density ?? "comfortable";
  localStorage.setItem("nl.theme", JSON.stringify(p));
}
