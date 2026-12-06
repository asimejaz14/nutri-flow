"use client";
import { createContext, useCallback, useContext, useState } from "react";

export type QuickLogMode = "search" | "describe" | "estimate";
export type QuickLogOpts = { date?: string; mealCategoryId?: number | null; mode?: QuickLogMode };

const Ctx = createContext<{ open: (o?: QuickLogOpts) => void; close: () => void; state: (QuickLogOpts & { open: boolean }) }>({
  open: () => {}, close: () => {}, state: { open: false },
});

export function QuickLogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<QuickLogOpts & { open: boolean }>({ open: false });
  const open = useCallback((o: QuickLogOpts = {}) => setState({ ...o, open: true }), []);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return <Ctx.Provider value={{ open, close, state }}>{children}</Ctx.Provider>;
}
export const useQuickLog = () => useContext(Ctx);
