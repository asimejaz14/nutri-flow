"use client";
import { animate, useMotionValue, useReducedMotion, useTransform, motion } from "motion/react";
import { useEffect } from "react";
import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function EmptyState({ icon, title, body, action, className }: { icon?: React.ReactNode; title: string; body?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-3 py-10 px-1", className)}>
      {icon && <div className="size-12 rounded-full bg-accent-soft grid place-items-center text-accent-text">{icon}</div>}
      <div>
        <p className="text-[15px] font-medium text-ink">{title}</p>
        {body && <p className="text-[13px] text-ink-3 mt-1 max-w-[46ch] leading-relaxed">{body}</p>}
      </div>
      {action}
    </div>
  );
}

/** Small inline marker. Used sparingly: only for state the user must notice (estimate, modified, archived). */
export function Mark({ tone = "neutral", children, className, title }: { tone?: "neutral" | "accent" | "warn" | "danger"; children: React.ReactNode; className?: string; title?: string }) {
  const tones = {
    neutral: "text-ink-2 bg-surface-3/80",
    accent: "text-accent-ink bg-accent",
    warn: "text-[color-mix(in_oklch,var(--warn)_55%,var(--ink))] bg-warn-soft",
    danger: "text-danger bg-danger-soft",
  };
  return <span title={title} className={cn("inline-flex items-center gap-1 h-5 px-2 rounded-full text-[10.5px] font-bold leading-none whitespace-nowrap tracking-[0.01em]", tones[tone], className)}>{children}</span>;
}

/** Number that tweens to its new value — budgets visibly "move" when food is logged. */
export function AnimatedNumber({ value, format = (n) => Math.round(n).toLocaleString(), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration: 0.6, ease: [0.23, 1, 0.32, 1] });
    return () => c.stop();
  }, [value, reduce, mv]);
  return <motion.span className={cn("num", className)}>{text}</motion.span>;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="num inline-grid place-items-center min-w-5 h-5 px-1 rounded-[5px] border border-line-strong bg-surface-2 text-[11px] text-ink-3">{children}</kbd>;
}

export function SectionTitle({ children, action, className }: { children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-end justify-between gap-3 mb-3", className)}>
      <h2 className="display text-[19px] font-medium tracking-[-0.025em] text-ink">{children}</h2>
      {action}
    </div>
  );
}
