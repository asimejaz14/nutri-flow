"use client";
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from "motion/react";
import { X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { EASE_DRAWER, EASE_OUT } from "@/lib/motion";

function useIsMobile() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const q = matchMedia("(max-width: 767px)");
    const f = () => setM(q.matches);
    f();
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  return m;
}

/**
 * Responsive overlay: bottom drawer on mobile (drag / flick to dismiss), right side panel on desktop.
 * Enter and exit travel the same path so dismissal feels spatially consistent.
 */
export function Sheet({
  open, onClose, title, description, children, footer, width = 520, className,
}: {
  open: boolean; onClose: () => void; title?: React.ReactNode; description?: React.ReactNode; children: React.ReactNode;
  footer?: React.ReactNode; width?: number; className?: string;
}) {
  const mobile = useIsMobile();
  const reduce = useReducedMotion();
  const drag = useDragControls();
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const prevFocus = document.activeElement as HTMLElement | null;
    setTimeout(() => (panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>("input:not([type=time]):not([type=date]), textarea"))?.focus(), 60);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 500) onClose();
  };

  if (!mounted) return null;
  const hidden = reduce ? { opacity: 0 } : mobile ? { y: "100%" } : { x: "100%" };
  const shown = reduce ? { opacity: 1 } : mobile ? { y: 0 } : { x: 0 };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0" style={{ zIndex: "var(--z-overlay)" as unknown as number }} role="dialog" aria-modal="true">
          <motion.div className="absolute inset-0 bg-[oklch(0.15_0.01_80/0.28)] backdrop-blur-[2px]" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE_OUT }} />
          <motion.div
            ref={panel}
            initial={hidden} animate={shown} exit={{ ...hidden, transition: { duration: 0.24, ease: EASE_DRAWER } }}
            transition={{ duration: 0.42, ease: EASE_DRAWER }}
            drag={mobile && !reduce ? "y" : false} dragControls={drag} dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.04, bottom: 0.6 }} onDragEnd={onDragEnd}
            style={mobile ? undefined : { width }}
            className={cn(
              "absolute flex flex-col bg-surface shadow-[var(--shadow-overlay)]",
              mobile ? "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[var(--radius-xl)]" : "right-3 top-3 bottom-3 max-w-[calc(100vw-1.5rem)] rounded-[var(--radius-xl)]",
              className,
            )}
          >
            {mobile && (
              <div className="pt-2.5 pb-1 grid place-items-center touch-none cursor-grab active:cursor-grabbing" onPointerDown={(e) => drag.start(e)}>
                <div className="h-1 w-10 rounded-full bg-line-strong" />
              </div>
            )}
            {(title || description) && (
              <div className="flex items-start gap-3 px-6 pt-3 md:pt-6 pb-4" onPointerDown={(e) => mobile && drag.start(e)}>
                <div className="flex-1 min-w-0">
                  {title && <h2 className="display text-[22px] font-medium tracking-[-0.03em] text-ink">{title}</h2>}
                  {description && <p className="text-[13px] text-ink-3 mt-0.5">{description}</p>}
                </div>
                <button aria-label="Close" onClick={onClose} className="pressable close-x -mr-1.5 -mt-0.5 size-8 grid place-items-center rounded-full text-ink-3 hover:text-ink hover:bg-surface-2">
                  <X size={16} weight="bold" />
                </button>
              </div>
            )}
            <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-6">
              {/* content settles in just behind the panel's slide */}
              <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, delay: 0.1, ease: EASE_OUT }}>
                {children}
              </motion.div>
            </div>
            {footer && <div className="border-t border-line px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex gap-2 justify-end bg-surface rounded-b-[var(--radius-xl)]">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
