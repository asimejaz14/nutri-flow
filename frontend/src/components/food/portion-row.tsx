"use client";
import { X } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Mark } from "@/components/ui/misc";
import { kcal, unitLabel } from "@/lib/format";
import { listItem } from "@/lib/motion";
import { stepFor } from "@/lib/units";
import type { Nutrients } from "@/lib/types";
import { MacroInline } from "@/components/charts/macro-bar";
import { Select } from "@/components/ui/select";

export type CartLine = {
  key: string;
  kind: "food" | "recipe" | "estimate";
  id?: number;
  name: string;
  quantity: number | "";
  unit: string;
  units: string[];
  nutrients: Nutrients | null;
  grams: number | null;
  estimate?: boolean;
  error?: string | null;
};

export function PortionRow({ line, onChange, onRemove }: { line: CartLine; onChange: (l: Partial<CartLine>) => void; onRemove: () => void }) {
  return (
    <motion.div layout variants={listItem} initial="hidden" animate="show" exit="exit"
      className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 py-3 border-b border-line last:border-0">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[14px] text-ink truncate">{line.name}</span>
          {line.estimate && <Mark tone="warn">Estimate</Mark>}
        </div>
        {line.nutrients ? <MacroInline n={line.nutrients} /> : <span className="text-[12px] text-danger">{line.error ?? "Choose a quantity"}</span>}
      </div>
      <div className="flex items-start gap-2">
        <span className="num text-[15px] text-ink pt-0.5">{line.nutrients ? kcal(line.nutrients.kcal) : "—"}<span className="text-[11px] text-ink-3 ml-0.5">kcal</span></span>
        <button aria-label={`Remove ${line.name}`} onClick={onRemove} className="pressable close-x size-7 -mt-0.5 grid place-items-center rounded-full text-ink-3 hover:text-ink hover:bg-surface-2">
          <X size={13} weight="bold" />
        </button>
      </div>
      {line.kind !== "estimate" && (
        <div className="col-span-2 flex gap-2">
          <NumberStepper size="sm" className="w-36" value={line.quantity} step={stepFor(line.unit)} onChange={(v) => onChange({ quantity: v })} ariaLabel={`Quantity of ${line.name}`} />
          <Select aria-label="Unit" value={line.unit} onValueChange={(unit) => onChange({ unit })} className="!h-8 !w-[116px] !px-3 text-[13px]"
            options={line.units.map((u) => ({ value: u, label: unitLabel(u, 2) }))} />
          {line.grams != null && line.unit !== "g" && <span className="self-center num text-[12px] text-ink-3">≈ {Math.round(line.grams)} g</span>}
        </div>
      )}
    </motion.div>
  );
}
