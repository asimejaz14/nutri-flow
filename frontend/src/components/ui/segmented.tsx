"use client";
import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "./cn";
import { t } from "@/lib/motion";

/** Pill segmented control with a shared-layout indicator. */
export function Segmented<T extends string>({
  value, onChange, options, className, size = "md", tone = "light",
}: {
  value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string; size?: "sm" | "md"; tone?: "light" | "ink";
}) {
  const id = useId();
  return (
    <div role="tablist" className={cn("inline-flex p-1 rounded-full bg-surface-3/70", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button key={o.value} role="tab" aria-selected={active} type="button" onClick={() => onChange(o.value)}
            className={cn("relative pressable px-3.5 font-semibold rounded-full flex-1 whitespace-nowrap",
              size === "sm" ? "h-7 text-[12px]" : "h-8.5 text-[13px]",
              active ? (tone === "ink" ? "text-on-ink" : "text-ink") : "text-ink-3 hover:text-ink-2")}>
            {active && (
              <motion.span layoutId={`seg-${id}`} transition={t.layout} initial={false}
                className={cn("absolute inset-0 rounded-full shadow-[var(--shadow-1)]", tone === "ink" ? "bg-ink" : "bg-surface")} />
            )}
            <span className="relative z-10 flex items-center justify-center gap-1.5">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
