"use client";
import { motion } from "motion/react";

export type Ring = { key: string; label: string; color: string; consumed: number; planned: number; target: number | null };

/**
 * Concentric progress rings — one per nutrient, outermost = energy.
 * Solid arc = eaten, translucent continuation = still planned today, small outer cap = over target.
 */
export function RingStack({ rings, size = 260, stroke = 13, gap = 6, children }: { rings: Ring[]; size?: number; stroke?: number; gap?: number; children?: React.ReactNode }) {
  const c = size / 2;
  const ease = [0.23, 1, 0.32, 1] as const;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        {rings.map((r, i) => {
          const radius = c - stroke / 2 - 2 - i * (stroke + gap);
          if (radius < stroke) return null;
          const circ = 2 * Math.PI * radius;
          const tgt = r.target && r.target > 0 ? r.target : null;
          const eaten = tgt ? Math.min(r.consumed / tgt, 1) : 0;
          const planned = tgt ? Math.max(0, Math.min((r.consumed + r.planned) / tgt, 1) - eaten) : 0;
          const over = tgt ? r.consumed > tgt * 1.02 : false;
          return (
            <g key={r.key}>
              <circle cx={c} cy={c} r={radius} fill="none" stroke={r.color} strokeOpacity={0.14} strokeWidth={stroke} />
              <circle cx={c} cy={c} r={radius} fill="none" stroke={r.color} strokeOpacity={0.38} strokeWidth={stroke} strokeLinecap="round"
                strokeDasharray={`${circ * planned} ${circ}`} strokeDashoffset={-circ * eaten}
                style={{ transition: "stroke-dasharray 700ms cubic-bezier(0.23,1,0.32,1), stroke-dashoffset 700ms cubic-bezier(0.23,1,0.32,1)", opacity: planned > 0.005 ? 1 : 0 }} />
              <motion.circle cx={c} cy={c} r={radius} fill="none" stroke={over ? "var(--warn)" : r.color} strokeWidth={stroke} strokeLinecap="round"
                initial={{ pathLength: 0 }} animate={{ pathLength: Math.max(eaten, 0.0001), opacity: eaten > 0.005 ? 1 : 0 }}
                transition={{ duration: 0.9, delay: 0.06 * i, ease }} />
            </g>
          );
        })}
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center text-center">{children}</div>}
    </div>
  );
}
