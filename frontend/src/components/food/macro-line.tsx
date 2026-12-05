import { cn } from "@/lib/cn";
import { fmtNutrient } from "@/lib/format";
import type { Nutrients } from "@/lib/types";

/** Compact nutrition read-out: "420 kcal · 32P 40C 12F". Colour lives in the letter, not in pills. */
export function MacroLine({ n, className, kcal = true, size = "xs" }: { n: Partial<Nutrients>; className?: string; kcal?: boolean; size?: "xs" | "2xs" }) {
  return (
    <span className={cn("tnum inline-flex flex-wrap items-baseline gap-x-2.5 text-muted", size === "xs" ? "text-xs" : "text-2xs", className)}>
      {kcal ? (
        <span>
          <span className="font-semibold text-ink">{fmtNutrient("energy_kcal", n.energy_kcal ?? 0)}</span> kcal
        </span>
      ) : null}
      <span>
        <span className="font-semibold text-ink-2">{fmtNutrient("protein_g", n.protein_g ?? 0)}</span>
        <span className="font-bold text-protein">P</span>
      </span>
      <span>
        <span className="font-semibold text-ink-2">{fmtNutrient("carbs_g", n.carbs_g ?? 0)}</span>
        <span className="font-bold text-carbs">C</span>
      </span>
      <span>
        <span className="font-semibold text-ink-2">{fmtNutrient("fat_g", n.fat_g ?? 0)}</span>
        <span className="font-bold text-fat">F</span>
      </span>
    </span>
  );
}
