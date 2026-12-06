"use client";
import { Moon, Sun } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useSyncExternalStore } from "react";
import { cn } from "@/components/ui/cn";
import { api } from "@/lib/api";
import { qk, useProfile } from "@/lib/queries";
import type { Profile, ThemePrefs } from "@/lib/types";
import { applyTheme } from "./theme";

// Read the resolved theme straight off <html data-theme>, so the icon is always in step.
const subscribe = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const isDark = () => document.documentElement.dataset.theme === "dark";

/** Swap light / dark with a whole-page cross-fade (View Transitions where supported). */
export function switchTheme(next: ThemePrefs, reduce: boolean | null) {
  const run = () => applyTheme(next);
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (reduce || !doc.startViewTransition) return run();
  document.documentElement.classList.add("theme-switching");
  const vt = doc.startViewTransition(run) as { finished: Promise<void> };
  vt.finished.finally(() => document.documentElement.classList.remove("theme-switching"));
}

export function ThemeToggle({ className }: { className?: string }) {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  const reduce = useReducedMotion();
  const profile = useProfile();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (theme_prefs: ThemePrefs) => api<Profile>("/profile", { method: "PUT", json: { theme_prefs } }),
    onSuccess: (p) => qc.setQueryData(qk.profile, p),
  });

  const toggle = () => {
    const next: ThemePrefs = { ...(profile.data?.theme_prefs ?? {}), mode: dark ? "light" : "dark" };
    qc.setQueryData<Profile>(qk.profile, (p) => (p ? { ...p, theme_prefs: next } : p));
    switchTheme(next, reduce);
    save.mutate(next);
  };

  return (
    <button onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}
      className={cn("pressable group relative size-10 rounded-full grid place-items-center overflow-hidden bg-surface text-ink-2 shadow-[var(--shadow-1)] ring-1 ring-line hover:text-ink hover:ring-line-strong hover:shadow-[var(--shadow-2)]", className)}>
      {/* soft light behind the icon on hover */}
      <span aria-hidden className={cn("absolute inset-1 rounded-full opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-100",
        dark ? "bg-[oklch(0.75_0.1_250/0.35)]" : "bg-[oklch(0.85_0.15_80/0.55)]")} />
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={dark ? "moon" : "sun"} className="relative grid place-items-center"
          initial={reduce ? { opacity: 0 } : { opacity: 0, rotate: -90, scale: 0.4, filter: "blur(4px)" }}
          animate={{ opacity: 1, rotate: 0, scale: 1, filter: "blur(0px)" }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, rotate: 90, scale: 0.4, filter: "blur(4px)" }}
          transition={{ type: "spring", visualDuration: 0.35, bounce: 0.25 }}>
          {dark ? <Moon size={18} weight="fill" /> : <Sun size={18} weight="fill" className="transition-transform duration-500 ease-out group-hover:rotate-45" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
