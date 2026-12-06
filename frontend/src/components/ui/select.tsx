"use client";
import { CaretDown, Check } from "@phosphor-icons/react";
import { Children, Fragment, forwardRef, isValidElement, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { cn } from "./cn";
import { Popover } from "./popover";

export type SelectOption = { value: string; label: React.ReactNode; disabled?: boolean };
/** Mirrors the bit of a native change event callers read: `e.target.value`. */
export type SelectChange = { target: { value: string } };

type Props = {
  value?: string | number | null;
  onChange?: (e: SelectChange) => void;
  onValueChange?: (v: string) => void;
  options?: SelectOption[];
  /** `<option>` children, so it drops in where a native `<select>` was. */
  children?: React.ReactNode;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** "field" looks like an input; "ghost" is bare inline text. */
  variant?: "field" | "ghost";
  align?: "start" | "end";
  id?: string;
  "aria-label"?: string;
};

function optionsFrom(children: React.ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  const walk = (nodes: React.ReactNode) =>
    Children.forEach(nodes, (n) => {
      if (!isValidElement(n)) return;
      const p = n.props as { value?: unknown; children?: React.ReactNode; disabled?: boolean };
      if (n.type === Fragment) return walk(p.children);
      if (n.type === "option") out.push({ value: String(p.value ?? ""), label: p.children, disabled: p.disabled });
    });
  walk(children);
  return out;
}

const text = (n: React.ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : isValidElement(n) ? text((n.props as { children?: React.ReactNode }).children) : "";

/** Listbox dropdown — keyboard navigable (arrows, Home/End, type-ahead, Enter, Escape). */
export const Select = forwardRef<HTMLButtonElement, Props>(function Select(
  { value, onChange, onValueChange, options, children, placeholder = "Select…", disabled, className, variant = "field", align = "start", id, ...aria }, ref,
) {
  const opts = useMemo(() => options ?? optionsFrom(children), [options, children]);
  const current = value == null ? "" : String(value);
  const selected = opts.find((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ s: "", t: 0 });
  const listId = useId();
  useImperativeHandle(ref, () => trigger.current!);

  const close = useCallback(() => setOpen(false), []);
  const choose = (o: SelectOption) => {
    if (o.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (o.value === current) return;
    onChange?.({ target: { value: o.value } });
    onValueChange?.(o.value);
  };

  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, opts.findIndex((o) => o.value === current));
    setActive(i);
    requestAnimationFrame(() => {
      list.current?.focus();
      list.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: "center" });
    });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (to: number) => {
    const n = opts.length;
    if (!n) return;
    let i = (to + n) % n, guard = 0;
    while (opts[i]?.disabled && guard++ < n) i = (i + (to >= active ? 1 : -1) + n) % n;
    setActive(i);
    list.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(active - 1); }
    else if (e.key === "Home") { e.preventDefault(); move(0); }
    else if (e.key === "End") { e.preventDefault(); move(opts.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (opts[active]) choose(opts[active]); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { s: (now - typed.current.t < 600 ? typed.current.s : "") + e.key.toLowerCase(), t: now };
      const i = opts.findIndex((o) => text(o.label).toLowerCase().startsWith(typed.current.s));
      if (i >= 0) move(i);
    }
  };

  return (
    <>
      <button
        ref={trigger} id={id} type="button" disabled={disabled} aria-label={aria["aria-label"]}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); } }}
        className={cn(
          variant === "field"
            ? "field-input !cursor-pointer text-left"
            : "h-7 -mx-1 px-1 rounded-[8px] text-ink-2 hover:text-ink hover:bg-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-ink/20",
          "group", className,
        )}
      >
        <span className="flex items-center gap-2 w-full min-w-0">
          <span className={cn("flex-1 min-w-0 truncate", !selected && "text-ink-3")}>{selected ? selected.label : placeholder}</span>
          <CaretDown size={12} weight="bold" className={cn("shrink-0 text-ink-3 transition-transform duration-200", open && "rotate-180")} />
        </span>
      </button>
      <Popover anchor={trigger} open={open} onClose={close} align={align} role="presentation" className="max-w-[min(360px,calc(100vw-16px))]">
        <div ref={list} id={listId} role="listbox" tabIndex={-1} aria-label={aria["aria-label"]} aria-activedescendant={`${listId}-${active}`}
          onKeyDown={onListKey} className="max-h-[288px] overflow-y-auto overscroll-contain outline-none flex flex-col gap-px">
          {opts.map((o, i) => {
            const isSel = o.value === current;
            return (
              <div key={o.value + i} id={`${listId}-${i}`} data-i={i} role="option" aria-selected={isSel} aria-disabled={o.disabled || undefined}
                onPointerMove={() => !o.disabled && active !== i && setActive(i)}
                onClick={() => choose(o)}
                className={cn(
                  "flex items-center gap-2.5 min-h-9 px-2.5 py-1.5 rounded-[10px] text-[13.5px] cursor-pointer select-none transition-colors duration-75",
                  i === active && "bg-surface-2", isSel ? "font-semibold text-ink" : "text-ink-2", o.disabled && "opacity-40 cursor-not-allowed",
                )}>
                <span className="flex-1 min-w-0 truncate">{o.label}</span>
                <Check size={14} weight="bold" className={cn("shrink-0", isSel ? "opacity-100" : "opacity-0")} />
              </div>
            );
          })}
        </div>
      </Popover>
    </>
  );
});
