"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";

const noop = () => () => {};
type Pos = { top: number; left: number; minWidth: number; above: boolean };

/**
 * Floating panel anchored to a trigger. Rendered in a portal so it is never clipped by
 * sheets or scroll containers; flips above the trigger when there's no room below.
 * Escape and outside clicks close it without also closing the sheet underneath.
 */
export function Popover({
  anchor, open, onClose, children, align = "start", matchWidth = true, className, role = "dialog", label,
}: {
  anchor: React.RefObject<HTMLElement | null>; open: boolean; onClose: () => void; children: React.ReactNode;
  align?: "start" | "end" | "center"; matchWidth?: boolean; className?: string; role?: string; label?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const client = useSyncExternalStore(noop, () => true, () => false); // portal only after hydration

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current, p = panel.current;
      if (!a) return;
      const r = a.getBoundingClientRect();
      const w = p?.offsetWidth ?? r.width, h = p?.offsetHeight ?? 0;
      const below = innerHeight - r.bottom - 8, aboveSpace = r.top - 8;
      const above = h + 6 > below && aboveSpace > below;
      let left = align === "end" ? r.right - w : align === "center" ? r.left + r.width / 2 - w / 2 : r.left;
      left = Math.max(8, Math.min(left, innerWidth - w - 8));
      const top = Math.max(8, Math.min(above ? r.top - h - 6 : r.bottom + 6, innerHeight - h - 8)); // always fully on screen
      setPos({ top, left, minWidth: matchWidth ? r.width : 0, above });
    };
    // Two frames: the first gives the panel a size, the second places it with that size.
    let id = requestAnimationFrame(() => { place(); id = requestAnimationFrame(place); });
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
      if ((t as Element).closest?.("[data-popover]")) return; // a nested popover
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // don't close the sheet as well
      onClose();
      anchor.current?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, onClose, anchor, align, matchWidth]);

  if (!client) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panel} data-popover role={role} aria-label={label}
          initial={{ opacity: 0, scale: 0.97, y: pos?.above ? 4 : -4 }}
          animate={pos ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          style={{
            position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, minWidth: pos?.minWidth, zIndex: 100,
            transformOrigin: `${align === "end" ? "right" : align === "center" ? "center" : "left"} ${pos?.above ? "bottom" : "top"}`,
          }}
          className={cn("rounded-[16px] bg-surface p-1.5 shadow-[var(--shadow-overlay)] ring-1 ring-line", className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
