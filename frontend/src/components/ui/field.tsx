"use client";
import { forwardRef, useId } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "./cn";

export function Field({
  label, hint, error, children, className, htmlFor, optional,
}: {
  label?: string; hint?: string; error?: string | null; children: React.ReactNode; className?: string; htmlFor?: string; optional?: boolean;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-[12.5px] font-semibold text-ink-2 flex items-baseline gap-1.5">
          {label}
          {optional && <span className="text-[11px] font-normal text-ink-3">optional</span>}
        </label>
      )}
      {children}
      <AnimatePresence initial={false} mode="popLayout">
        {error ? (
          <motion.p key="e" initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-[12px] text-danger" role="alert">
            {error}
          </motion.p>
        ) : hint ? (
          <p key="h" className="text-[12px] text-ink-3 leading-snug">{hint}</p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; suffix?: string; prefix?: React.ReactNode };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, invalid, suffix, prefix, ...rest }, ref) {
  const id = useId();
  if (!suffix && !prefix) return <input ref={ref} id={rest.id ?? id} aria-invalid={invalid || undefined} className={cn("field-input", className)} {...rest} />;
  return (
    <div className="relative">
      {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none">{prefix}</span>}
      <input ref={ref} id={rest.id ?? id} aria-invalid={invalid || undefined} className={cn("field-input", prefix && "pl-9", suffix && "pr-12", className)} {...rest} />
      {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-ink-3 pointer-events-none num">{suffix}</span>}
    </div>
  );
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={cn("field-input", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn("field-input resize-y min-h-20", className)} {...rest} />;
});
