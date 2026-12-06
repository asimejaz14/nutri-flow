"use client";
import { motion } from "motion/react";
import { AnimatedNumber } from "@/components/ui/misc";
import { kcal } from "@/lib/format";

/**
 * The Loop — signature budget dial.
 * Solid arc = eaten. Dashed arc = still planned today. Outer warn arc = over target.
 */
export function LoopDial({ target, consumed, upcoming, size = 232 }: { target: number | null; consumed: number; upcoming: number; size?: number }) {
  const stroke = 14;
  const r = (size - stroke * 2 - 8) / 2;
  const c = size / 2;
  const tgt = target && target > 0 ? target : null;
  const eatenFrac = tgt ? Math.min(consumed / tgt, 1) : 0;
  const plannedFrac = tgt ? Math.min((consumed + upcoming) / tgt, 1) - eatenFrac : 0;
  const overFrac = tgt ? Math.min(Math.max(consumed - tgt, 0) / tgt, 1) : 0;
  const remaining = tgt ? tgt - consumed : null;
  const ease = [0.23, 1, 0.32, 1] as const;
  const circ = 2 * Math.PI * r;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        {/* planned: thinner, translucent arc continuing after the eaten arc (CSS transition, off main thread) */}
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--accent)" strokeOpacity={0.38} strokeWidth={stroke - 6}
          strokeDasharray={`${circ * plannedFrac} ${circ}`} strokeDashoffset={-circ * eatenFrac}
          style={{ transition: "stroke-dasharray 700ms cubic-bezier(0.23,1,0.32,1), stroke-dashoffset 700ms cubic-bezier(0.23,1,0.32,1)" }} />
        {/* eaten (solid) */}
        <motion.circle cx={c} cy={c} r={r} fill="none" stroke="var(--accent)" strokeWidth={stroke} strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.max(eatenFrac, 0.0001), opacity: eatenFrac > 0 ? 1 : 0 }}
          transition={{ duration: 0.8, ease }} />
        {/* over target */}
        <motion.circle cx={c} cy={c} r={r + stroke / 2 + 5} fill="none" stroke="var(--warn)" strokeWidth={4} strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.max(overFrac, 0.0001), opacity: overFrac > 0 ? 1 : 0 }}
          transition={{ duration: 0.8, ease }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {remaining === null ? (
          <>
            <AnimatedNumber value={consumed} className="text-[40px] leading-none font-medium tracking-[-0.04em]" />
            <span className="mt-1.5 text-[12px] text-ink-3">kcal eaten · no target</span>
          </>
        ) : remaining >= 0 ? (
          <>
            <AnimatedNumber value={remaining} className="text-[44px] leading-none font-medium tracking-[-0.045em]" />
            <span className="mt-1.5 text-[12px] text-ink-3">kcal left of <span className="num">{kcal(tgt)}</span></span>
          </>
        ) : (
          <>
            <AnimatedNumber value={-remaining} className="text-[44px] leading-none font-medium tracking-[-0.045em] text-[color-mix(in_oklch,var(--warn)_70%,var(--ink))]" />
            <span className="mt-1.5 text-[12px] text-ink-3">kcal over <span className="num">{kcal(tgt)}</span></span>
          </>
        )}
      </div>
    </div>
  );
}
