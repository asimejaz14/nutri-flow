"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "./cn";

export type MenuItem = { label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | "divider";

/** Small action menu. Scales from its trigger corner (origin-aware), keyboard navigable. */
export function Menu({ trigger, items, align = "end", label = "Actions" }: { trigger: (p: { open: boolean; toggle: () => void }) => React.ReactNode; items: MenuItem[]; align?: "start" | "end"; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const btns = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    setTimeout(() => listRef.current?.querySelector<HTMLButtonElement>("button")?.focus(), 0);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      <AnimatePresence>
        {open && (
          <motion.div ref={listRef} role="menu" aria-label={label}
            initial={{ opacity: 0, scale: 0.96, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: align === "end" ? "top right" : "top left", zIndex: 40 }}
            className={cn("absolute top-full mt-1 min-w-[210px] p-1.5 rounded-[16px] bg-surface shadow-[var(--shadow-overlay)]", align === "end" ? "right-0" : "left-0")}>
            {items.map((it, i) =>
              it === "divider" ? <div key={i} className="my-1 h-px bg-line" /> : (
                <button key={i} role="menuitem" disabled={it.disabled} onClick={() => { setOpen(false); it.onSelect(); }}
                  className={cn("w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[10px] text-[13px] font-medium text-left outline-none transition-colors duration-100 disabled:opacity-40",
                    it.danger ? "text-danger hover:bg-danger-soft focus:bg-danger-soft" : "text-ink hover:bg-surface-2 focus:bg-surface-2")}>
                  {it.icon && <span className={it.danger ? "" : "text-ink-3"}>{it.icon}</span>}
                  {it.label}
                </button>
              ),
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
