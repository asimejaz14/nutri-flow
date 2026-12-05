"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { todayISO } from "@/lib/format";
import { LogSheet } from "./log-sheet";

export interface LogOptions {
  date?: string;
  mealCategoryId?: number | null;
  tab?: "search" | "describe" | "saved" | "estimate";
}

const Ctx = createContext<{ openLog: (o?: LogOptions) => void }>({ openLog: () => {} });

export function LogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; opts: LogOptions; n: number }>({ open: false, opts: {}, n: 0 });
  const openLog = useCallback((o: LogOptions = {}) => setState((s) => ({ open: true, opts: o, n: s.n + 1 })), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        openLog();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openLog]);

  return (
    <Ctx.Provider value={{ openLog }}>
      {children}
      <LogSheet
        key={state.n}
        open={state.open}
        onOpenChange={(open) => setState((s) => ({ ...s, open }))}
        date={state.opts.date ?? todayISO()}
        mealCategoryId={state.opts.mealCategoryId}
        initialTab={state.opts.tab}
      />
    </Ctx.Provider>
  );
}

export const useLogSheet = () => useContext(Ctx);
