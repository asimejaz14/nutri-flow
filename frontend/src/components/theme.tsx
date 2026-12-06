"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useMe } from "@/lib/queries";
import type { Preferences } from "@/lib/types";

export const FONT_STACKS: Record<NonNullable<Preferences["font"]>, { label: string; stack: string }> = {
  manrope: { label: "Manrope", stack: '"Manrope Variable", ui-sans-serif, system-ui, sans-serif' },
  inter: { label: "Inter", stack: '"Inter Variable", ui-sans-serif, system-ui, sans-serif' },
  geist: { label: "Geist", stack: 'var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif' },
  plex: { label: "IBM Plex Sans", stack: '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif' },
};

const DEFAULTS: Required<Pick<Preferences, "theme" | "accent" | "font" | "density" | "units">> = {
  theme: "system",
  accent: "#1F7A55",
  font: "manrope",
  density: "comfortable",
  units: "metric",
};

type Resolved = typeof DEFAULTS;
const Ctx = createContext<{ prefs: Resolved; preview: (p: Partial<Preferences> | null) => void }>({ prefs: DEFAULTS, preview: () => {} });

/** Readable text colour on top of an arbitrary accent (WCAG relative luminance). */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.36 ? "#141a16" : "#ffffff";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // Signed-out pages have no session to read; skip the request there.
  const { data: me } = useMe(!/^\/(login|register)/.test(pathname));
  const [draft, setDraft] = useState<Partial<Preferences> | null>(null);
  const prefs = useMemo<Resolved>(() => ({ ...DEFAULTS, ...(me?.preferences ?? {}), ...(draft ?? {}) }) as Resolved, [me, draft]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark = prefs.theme === "dark" || (prefs.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.theme = dark ? "dark" : "light";
      // keep accent readable in dark mode by lifting its lightness slightly
      root.style.setProperty("--accent", dark ? `color-mix(in oklab, ${prefs.accent} 78%, white)` : prefs.accent);
      root.style.setProperty("--accent-ink", dark ? "#0f1411" : inkOn(prefs.accent));
      root.style.setProperty("--font-sans", FONT_STACKS[prefs.font]?.stack ?? FONT_STACKS.manrope.stack);
      root.dataset.density = prefs.density;
      try {
        localStorage.setItem("nutriloop:prefs", JSON.stringify({ theme: prefs.theme }));
      } catch {
        /* storage unavailable */
      }
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#121513" : "#f4f5f2");
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs]);

  return <Ctx.Provider value={{ prefs, preview: setDraft }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
