"use client";
import { Minus, Plus } from "@phosphor-icons/react";
import { cn } from "./cn";

/** Quantity control with step buttons — tap-friendly on mobile, keyboard friendly on desktop. */
export function NumberStepper({
  value, onChange, step = 1, min = 0, className, ariaLabel, size = "md",
}: {
  value: number | ""; onChange: (v: number | "") => void; step?: number; min?: number; className?: string; ariaLabel?: string; size?: "sm" | "md";
}) {
  const n = typeof value === "number" ? value : 0;
  const round = (v: number) => Math.round(v * 100) / 100;
  const h = size === "sm" ? "h-9" : "h-11";
  return (
    <div className={cn("flex items-stretch rounded-full bg-surface-2 overflow-hidden ring-1 ring-transparent focus-within:ring-ink focus-within:bg-surface transition-[box-shadow,background-color] duration-150", h, className)}>
      <button type="button" aria-label="Decrease" className="pressable w-9 grid place-items-center text-ink-2 hover:bg-surface-3 hover:text-ink disabled:opacity-40"
        disabled={n - step < min} onClick={() => onChange(round(Math.max(min, n - step)))}>
        <Minus size={14} weight="bold" />
      </button>
      <input
        aria-label={ariaLabel} inputMode="decimal" type="number" step="any" min={min}
        value={value} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        onFocus={(e) => e.target.select()}
        className="num w-full min-w-0 bg-transparent text-center text-[15px] outline-none cursor-text"
      />
      <button type="button" aria-label="Increase" className="pressable w-9 grid place-items-center text-ink-2 hover:bg-surface-3 hover:text-ink" onClick={() => onChange(round(n + step))}>
        <Plus size={14} weight="bold" />
      </button>
    </div>
  );
}
