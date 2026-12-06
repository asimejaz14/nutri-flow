"use client";
import { CalendarBlank, CaretLeft, CaretRight } from "@phosphor-icons/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { localToday, parseISO, toISO } from "@/lib/dates";
import { cn } from "./cn";
import { Popover } from "./popover";

const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: "short" }));
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const fmt = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Calendar panel (days → months → years). Monday-first, keyboard navigable. */
export function Calendar({ value, onSelect, min, max }: { value?: string; onSelect: (iso: string) => void; min?: string; max?: string }) {
  const today = localToday();
  const base = parseISO(value || today);
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const [cursor, setCursor] = useState({ y: base.getFullYear(), m: base.getMonth() });
  const [focus, setFocus] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  const years = useRef<HTMLDivElement>(null);

  const out = (iso: string) => (min && iso < min) || (max && iso > max);
  const shift = (n: number) => setCursor(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  useEffect(() => {
    if (view === "days") grid.current?.querySelector<HTMLElement>(`[data-iso="${focus}"]`)?.focus();
    if (view === "years") years.current?.querySelector<HTMLElement>(`[data-y="${cursor.y}"]`)?.scrollIntoView({ block: "center" });
  }, [focus, view, cursor.y]);

  const first = new Date(cursor.y, cursor.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => toISO(new Date(cursor.y, cursor.m, 1 - lead + i)));

  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step == null && e.key !== "PageUp" && e.key !== "PageDown") return;
    e.preventDefault();
    const d = parseISO(focus);
    if (step != null) d.setDate(d.getDate() + step); else d.setMonth(d.getMonth() + (e.key === "PageUp" ? -1 : 1));
    const iso = toISO(d);
    setFocus(iso);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  const y0 = new Date().getFullYear();
  const yearList = Array.from({ length: 111 }, (_, i) => y0 + 5 - i);

  return (
    <div className="w-[284px] p-1.5 select-none">
      <div className="flex items-center gap-1 mb-2">
        <button type="button" onClick={() => setView(view === "days" ? "years" : "days")}
          className="pressable h-8 px-2.5 rounded-[10px] text-[14px] font-bold hover:bg-surface-2 flex items-center gap-1.5">
          {first.toLocaleDateString(undefined, { month: "long" })} <span className="text-ink-3 font-semibold num">{cursor.y}</span>
          <CaretRight size={11} weight="bold" className={cn("text-ink-3 transition-transform duration-200", view !== "days" && "rotate-90")} />
        </button>
        <span className="flex-1" />
        {view === "days" && (
          <>
            <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="pressable size-8 grid place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"><CaretLeft size={14} weight="bold" /></button>
            <button type="button" aria-label="Next month" onClick={() => shift(1)} className="pressable size-8 grid place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"><CaretRight size={14} weight="bold" /></button>
          </>
        )}
      </div>

      {view === "days" && (
        <div role="grid" ref={grid} onKeyDown={onKey}>
          <div className="grid grid-cols-7 mb-1">
            {DOW.map((d) => <div key={d} className="h-7 grid place-items-center text-[11px] font-bold text-ink-3">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((iso) => {
              const d = parseISO(iso), inMonth = d.getMonth() === cursor.m, sel = iso === value, isToday = iso === today, disabled = !!out(iso);
              return (
                <button key={iso} type="button" data-iso={iso} disabled={disabled} tabIndex={iso === focus ? 0 : -1}
                  aria-label={d.toLocaleDateString(undefined, { dateStyle: "full" })} aria-pressed={sel}
                  onClick={() => onSelect(iso)}
                  className={cn(
                    "pressable relative mx-auto size-9 rounded-full text-[13px] num outline-none transition-colors duration-100",
                    "focus-visible:ring-2 focus-visible:ring-ink/30",
                    sel ? "bg-ink text-on-ink font-bold" : isToday ? "text-ink font-bold ring-1 ring-line-strong" : inMonth ? "text-ink hover:bg-surface-2" : "text-ink-3/60 hover:bg-surface-2",
                    disabled && "opacity-30 pointer-events-none",
                  )}>
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <div className="flex justify-between mt-2 pt-2 border-t border-line">
            <button type="button" disabled={!!out(today)} onClick={() => onSelect(today)} className="pressable h-8 px-3 rounded-full text-[12.5px] font-bold hover:bg-surface-2 disabled:opacity-40">Today</button>
          </div>
        </div>
      )}

      {view === "years" && (
        <div ref={years} className="grid grid-cols-4 gap-1 max-h-[268px] overflow-y-auto overscroll-contain">
          {yearList.map((y) => (
            <button key={y} type="button" data-y={y} onClick={() => { setCursor((c) => ({ ...c, y })); setView("months"); }}
              className={cn("pressable h-10 rounded-[10px] text-[13px] num", y === cursor.y ? "bg-ink text-on-ink font-bold" : "hover:bg-surface-2 text-ink-2")}>{y}</button>
          ))}
        </div>
      )}

      {view === "months" && (
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((m, i) => (
            <button key={m} type="button" onClick={() => { setCursor((c) => ({ ...c, m: i })); setView("days"); }}
              className={cn("pressable h-12 rounded-[12px] text-[13.5px] font-semibold", i === cursor.m ? "bg-ink text-on-ink" : "hover:bg-surface-2 text-ink-2")}>{m}</button>
          ))}
        </div>
      )}
    </div>
  );
}

type Props = {
  value?: string; onChange?: (e: { target: { value: string } }) => void; onValueChange?: (v: string) => void;
  min?: string; max?: string; disabled?: boolean; className?: string; placeholder?: string; id?: string; "aria-label"?: string;
};

/** Date field with a calendar popover. Value is an ISO date (YYYY-MM-DD). */
export const DateInput = forwardRef<HTMLButtonElement, Props>(function DateInput(
  { value, onChange, onValueChange, min, max, disabled, className, placeholder = "Pick a date", id, ...aria }, ref,
) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => trigger.current!);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={trigger} id={id} type="button" disabled={disabled} aria-label={aria["aria-label"]} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((o) => !o)} className={cn("field-input !cursor-pointer text-left", className)}>
        <span className="flex items-center gap-2 w-full min-w-0">
          <span className={cn("flex-1 min-w-0 truncate num", !value && "text-ink-3")}>{value ? fmt(value) : placeholder}</span>
          <CalendarBlank size={15} className="shrink-0 text-ink-3" />
        </span>
      </button>
      <Popover anchor={trigger} open={open} onClose={close} matchWidth={false} label="Choose date">
        <Calendar value={value} min={min} max={max} onSelect={(iso) => {
          setOpen(false);
          trigger.current?.focus();
          onChange?.({ target: { value: iso } });
          onValueChange?.(iso);
        }} />
      </Popover>
    </>
  );
});
