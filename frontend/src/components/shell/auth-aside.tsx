"use client";

import { motion } from "motion/react";
import { BudgetBar } from "@/components/budget/budget-bar";
import { spring } from "@/lib/motion";

const demo = [
  { key: "energy_kcal", label: "Energy", unit: "kcal", color: "var(--ink)", consumed: 1280, planned: 820, target: 2300 },
  { key: "protein_g", label: "Protein", unit: "g", color: "var(--protein)", consumed: 96, planned: 54, target: 160 },
  { key: "carbs_g", label: "Carbs", unit: "g", color: "var(--carbs)", consumed: 150, planned: 95, target: 230 },
  { key: "fat_g", label: "Fat", unit: "g", color: "var(--fat)", consumed: 52, planned: 21, target: 70 },
];

export function AuthAside() {
  return (
    <aside className="relative hidden overflow-hidden border-l border-line bg-surface lg:flex lg:flex-col lg:justify-center lg:px-16">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="max-w-[440px]">
        <p className="text-2xl font-extrabold leading-[1.05] tracking-[-0.03em]">
          Nutrition that
          <br />
          adapts to you.
        </p>
        <p className="mt-4 text-base text-muted">
          Treat each day as a budget. See what you&apos;ve eaten, what&apos;s still planned, and what&apos;s left — then let the rest of the day adjust when plans change.
        </p>
        <div className="mt-10 space-y-5 rounded-panel border border-line bg-paper p-6">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-semibold text-ink">Tuesday · Gym day</span>
            <Legend />
          </div>
          {demo.map(({ key, ...d }, i) => (
            <BudgetBar key={key} nutrientKey={key} {...d} delay={0.25 + i * 0.06} />
          ))}
        </div>
      </motion.div>
    </aside>
  );
}

export function Legend() {
  return (
    <span className="flex items-center gap-3 text-2xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-3 rounded-full bg-ink" /> Eaten
      </span>
      <span className="flex items-center gap-1.5">
        <span className="hatch h-2 w-3 rounded-full text-ink opacity-45" /> Planned
      </span>
    </span>
  );
}
