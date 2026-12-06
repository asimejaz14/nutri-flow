"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import type { Confidence } from "@/lib/types";

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("flex flex-col items-start gap-3 rounded-block border border-dashed border-line-strong px-5 py-6", className)}
    >
      {icon ? <div className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent [&>svg]:size-5">{icon}</div> : null}
      <div>
        <p className="font-semibold">{title}</p>
        {children ? <div className="mt-1 max-w-prose text-sm text-muted">{children}</div> : null}
      </div>
      {action}
    </motion.div>
  );
}

const confidenceCopy: Record<string, { label: string; tip: string }> = {
  estimate: { label: "Estimate", tip: "Approximate values. Real portions and recipes vary." },
  verified: { label: "Verified", tip: "Checked against a label or source by you." },
  reference: { label: "Reference", tip: "Rounded values from a published food composition table." },
};

/** Only estimates get a visible marker; reference data is the quiet default. */
export function ConfidenceMark({ confidence, always, compact }: { confidence: Confidence; always?: boolean; compact?: boolean }) {
  if (confidence !== "estimate" && !always) return null;
  const c = confidenceCopy[confidence] ?? confidenceCopy.estimate;
  if (compact)
    return (
      <span title={c.tip} aria-label={c.label} className="text-2xs font-bold text-warn">
        ≈
      </span>
    );
  return (
    <span
      title={c.tip}
      className={cn(
        "inline-flex items-center gap-1 rounded-[6px] px-1.5 py-px text-2xs font-semibold",
        confidence === "estimate" ? "bg-warn/12 text-warn" : confidence === "verified" ? "bg-accent-soft text-accent" : "bg-ink/[0.05] text-muted",
      )}
    >
      {confidence === "estimate" ? "≈ " : ""}
      {c.label}
    </span>
  );
}

export function SectionTitle({ children, action, className }: { children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <h2 className="text-base font-bold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  label,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  label: string;
  className?: string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.round(v * 100) / 100));
  return (
    <div className={cn("inline-flex h-10 items-stretch overflow-hidden rounded-ctl border border-line-strong bg-surface", className)}>
      <button type="button" aria-label={`Decrease ${label}`} onClick={() => set(value - step)} className="w-9 text-lg text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink">
        −
      </button>
      <input
        aria-label={label}
        type="number"
        inputMode="decimal"
        step="any"
        min={min}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
        className="tnum w-14 border-x border-line bg-transparent text-center text-sm font-semibold focus:outline-none"
      />
      <button type="button" aria-label={`Increase ${label}`} onClick={() => set((Number.isFinite(value) ? value : 0) + step)} className="w-9 text-lg text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink">
        +
      </button>
    </div>
  );
}
