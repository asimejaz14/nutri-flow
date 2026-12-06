"use client";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";
import { EASE_OUT } from "@/lib/motion";

type ConfirmOpts = { title: string; body?: React.ReactNode; confirmLabel?: string; danger?: boolean; requireText?: string };
const Ctx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(Ctx);

/** Promise-based confirmation for destructive operations. Modals stay centred (not origin-aware). */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const [typed, setTyped] = useState("");
  const resolver = useRef<(v: boolean) => void>(null);
  const confirm = useCallback((o: ConfirmOpts) => {
    setTyped("");
    setOpts(o);
    return new Promise<boolean>((res) => (resolver.current = res));
  }, []);
  const close = (v: boolean) => {
    resolver.current?.(v);
    setOpts(null);
  };
  useEffect(() => {
    if (!opts) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && close(false);
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [opts]);
  const blocked = !!opts?.requireText && typed !== opts.requireText;
  return (
    <Ctx.Provider value={confirm}>
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {opts && (
              <div className="fixed inset-0 grid place-items-center p-4" style={{ zIndex: 60 }}>
                <motion.div className="absolute inset-0 bg-black/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => close(false)} />
                <motion.div role="alertdialog" aria-modal="true"
                  initial={{ opacity: 0, scale: 0.96, y: 6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="relative w-full max-w-[420px] bg-surface rounded-[var(--radius-xl)] shadow-[var(--shadow-overlay)] p-6">
                  <h2 className="display text-[21px] font-medium tracking-[-0.03em]">{opts.title}</h2>
                  {opts.body && <div className="mt-1.5 text-[14px] text-ink-2 leading-relaxed">{opts.body}</div>}
                  {opts.requireText && (
                    <input autoFocus className="field-input mt-4" placeholder={`Type ${opts.requireText} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} />
                  )}
                  <div className="mt-5 flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
                    <Button autoFocus={!opts.requireText} variant={opts.danger ? "danger" : "primary"} disabled={blocked} onClick={() => close(true)}>
                      {opts.confirmLabel ?? "Confirm"}
                    </Button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </Ctx.Provider>
  );
}
