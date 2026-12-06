"use client";
import { Clock } from "@phosphor-icons/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { hhmm, nowHHMM } from "@/lib/dates";
import { cn } from "./cn";
import { Popover } from "./popover";

const pad = (n: number) => String(n).padStart(2, "0");
const split = (v?: string) => {
  const [h, m] = (v || "12:00").split(":").map(Number);
  return { h12: h % 12 || 12, m, pm: h >= 12 };
};
const join = (h12: number, m: number, pm: boolean) => `${pad((h12 % 12) + (pm ? 12 : 0))}:${pad(m)}`;

function Column({ items, selected, onPick, label }: { items: { v: number | boolean; label: string }[]; selected: number | boolean; onPick: (v: never) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "center" });
  }, [selected]);
  return (
    <div ref={ref} role="listbox" aria-label={label} className="h-[232px] overflow-y-auto overscroll-contain flex flex-col gap-0.5 px-0.5 scrollbar-none [scroll-padding-block:96px]">
      {items.map((it) => (
        <button key={String(it.v)} type="button" role="option" aria-selected={it.v === selected} onClick={() => onPick(it.v as never)}
          className={cn("pressable shrink-0 h-9 min-w-12 px-2 rounded-[10px] text-[14px] num transition-colors duration-100",
            it.v === selected ? "bg-ink text-on-ink font-bold" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

type Props = {
  value?: string; onChange?: (e: { target: { value: string } }) => void; onValueChange?: (v: string) => void;
  disabled?: boolean; className?: string; placeholder?: string; id?: string; "aria-label"?: string;
  /** "field" looks like an input; "ghost" is bare inline text. */
  variant?: "field" | "ghost";
  /** Minute granularity shown in the list (any existing minute value is kept and listed). */
  step?: number;
};

/** Time field with hour / minute / AM-PM columns. Value is 24h "HH:MM". */
export const TimeInput = forwardRef<HTMLButtonElement, Props>(function TimeInput(
  { value, onChange, onValueChange, disabled, className, placeholder = "--:--", id, variant = "field", step = 5, ...aria }, ref,
) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => trigger.current!);
  const close = useCallback(() => setOpen(false), []);
  const { h12, m, pm } = split(value);
  const emit = (v: string) => { onChange?.({ target: { value: v } }); onValueChange?.(v); };

  const minutes = Array.from(new Set([...Array.from({ length: 60 / step }, (_, i) => i * step), ...(value ? [m] : [])])).sort((a, b) => a - b);

  return (
    <>
      <button ref={trigger} id={id} type="button" disabled={disabled} aria-label={aria["aria-label"]} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          variant === "field" ? "field-input !cursor-pointer text-left" : "h-7 -mx-1 px-1 rounded-[8px] text-ink-2 hover:text-ink hover:bg-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-ink/20",
          className,
        )}>
        <span className="flex items-center gap-2 w-full min-w-0">
          <span className={cn("flex-1 min-w-0 whitespace-nowrap num", !value && "text-ink-3")}>{value ? hhmm(value) : placeholder}</span>
          <Clock size={variant === "field" ? 15 : 14} className="shrink-0 text-ink-3" />
        </span>
      </button>
      <Popover anchor={trigger} open={open} onClose={close} matchWidth={false} label="Choose time">
        <div className="flex gap-1 p-1">
          <Column label="Hour" selected={h12} onPick={(h: number) => emit(join(h, m, pm))}
            items={Array.from({ length: 12 }, (_, i) => ({ v: i + 1, label: String(i + 1) }))} />
          <div className="w-px bg-line my-1" />
          <Column label="Minute" selected={m} onPick={(mm: number) => emit(join(h12, mm, pm))}
            items={minutes.map((v) => ({ v, label: pad(v) }))} />
          <div className="w-px bg-line my-1" />
          <div className="flex flex-col gap-0.5 px-0.5">
            {[false, true].map((p) => (
              <button key={String(p)} type="button" aria-pressed={pm === p} onClick={() => emit(join(h12, m, p))}
                className={cn("pressable h-9 min-w-12 px-2 rounded-[10px] text-[13px] font-bold", pm === p ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-surface-2")}>
                {p ? "PM" : "AM"}
              </button>
            ))}
            <span className="flex-1" />
            <button type="button" onClick={() => { emit(nowHHMM()); setOpen(false); trigger.current?.focus(); }}
              className="pressable h-9 px-2 rounded-[10px] text-[12.5px] font-bold text-ink-2 hover:bg-surface-2 hover:text-ink">Now</button>
            <button type="button" onClick={() => { if (!value) emit(join(h12, m, pm)); setOpen(false); trigger.current?.focus(); }}
              className="pressable h-9 px-2 rounded-[10px] text-[12.5px] font-bold bg-surface-2 hover:bg-surface-3">Done</button>
          </div>
        </div>
      </Popover>
    </>
  );
});
