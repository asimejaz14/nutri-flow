"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Drawer } from "vaul";
import { useIsDesktop } from "@/hooks/use-media";
import { cn } from "@/lib/cn";

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** Hide the visible title (still announced to screen readers). */
  hideTitle?: boolean;
  bodyClassName?: string;
}

const widths = { sm: "max-w-[420px]", md: "max-w-[560px]", lg: "max-w-[720px]", xl: "max-w-[920px]" };

/**
 * Responsive sheet: a draggable bottom drawer on phones, a centred dialog on larger screens.
 * Both are focus-trapped and dismissable with Escape.
 */
export function Sheet({ open, onOpenChange, title, description, children, footer, size = "md", hideTitle, bodyClassName }: SheetProps) {
  const desktop = useIsDesktop();

  if (!desktop) {
    return (
      <Drawer.Root open={open} onOpenChange={onOpenChange} repositionInputs={false}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-[rgb(10_14_12/0.42)]" />
          <Drawer.Content
            aria-describedby={description ? undefined : undefined}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[94dvh] flex-col rounded-t-[20px] bg-surface shadow-float outline-none"
          >
            <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-ink/15" aria-hidden />
            <div className={cn("px-5 pb-2 pt-3", hideTitle && "sr-only")}>
              <Drawer.Title className="text-lg font-bold tracking-tight">{title}</Drawer.Title>
              {description ? <Drawer.Description className="mt-0.5 text-xs text-muted">{description}</Drawer.Description> : null}
            </div>
            <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5", bodyClassName)}>{children}</div>
            {footer ? <div className="border-t border-line bg-surface px-5 py-3 pb-safe">{footer}</div> : null}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-[rgb(10_14_12/0.36)] backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-6 pt-[8vh]">
              <Dialog.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  className={cn(
                    "pointer-events-auto relative flex max-h-[84vh] w-full flex-col rounded-panel border border-line bg-surface shadow-float outline-none",
                    widths[size],
                  )}
                  initial={{ opacity: 0, y: 12, scale: 0.98, filter: "blur(6px)" }}
                  animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: 6, scale: 0.985, filter: "blur(4px)", transition: { duration: 0.14 } }}
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                >
                  <div className={cn("flex items-start justify-between gap-4 px-6 pb-3 pt-5", hideTitle && "sr-only")}>
                    <div>
                      <Dialog.Title className="text-lg font-bold tracking-tight">{title}</Dialog.Title>
                      {description ? <Dialog.Description className="mt-0.5 text-xs text-muted">{description}</Dialog.Description> : null}
                    </div>
                  </div>
                  <Dialog.Close
                    className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink"
                    aria-label="Close"
                  >
                    <X className="size-[18px]" strokeWidth={2} />
                  </Dialog.Close>
                  <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-6", bodyClassName)}>{children}</div>
                  {footer ? <div className="rounded-b-panel border-t border-line bg-surface-2 px-6 py-3.5">{footer}</div> : null}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
