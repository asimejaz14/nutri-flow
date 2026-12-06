"use client";
import { forwardRef } from "react";
import { cn } from "./cn";
import { Spinner } from "./spinner";

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg" | "icon" | "icon-sm" | "icon-lg";

const base =
  "pressable inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold select-none rounded-full disabled:opacity-45 disabled:pointer-events-none [&_svg]:shrink-0";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-on-ink shadow-[var(--shadow-2)] hover:bg-[color-mix(in_oklch,var(--ink)_86%,var(--surface))] hover:-translate-y-px hover:shadow-[var(--shadow-float)]",
  accent: "bg-accent text-accent-ink shadow-[var(--shadow-1),var(--highlight)] hover:bg-accent-strong hover:-translate-y-px hover:shadow-[0_8px_24px_-8px_color-mix(in_oklch,var(--accent)_70%,transparent),var(--highlight)]",
  secondary: "bg-surface text-ink shadow-[var(--shadow-1)] ring-1 ring-line hover:ring-line-strong hover:bg-surface-2",
  ghost: "text-ink-2 hover:text-ink hover:bg-[color-mix(in_oklch,var(--ink)_6%,transparent)]",
  subtle: "bg-surface-2 text-ink hover:bg-surface-3",
  danger: "bg-danger text-white hover:brightness-95 hover:-translate-y-px shadow-[var(--shadow-1)] hover:shadow-[var(--shadow-2)]",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-[12.5px]",
  md: "h-10 px-4.5 text-[13.5px]",
  lg: "h-12 px-6 text-[14.5px]",
  icon: "size-10",
  "icon-sm": "size-8",
  "icon-lg": "size-12",
};

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} className={cn(base, variants[variant], sizes[size], className)} {...rest}>
      {loading ? <Spinner className="size-4" /> : null}
      {children}
    </button>
  );
});
