"use client";
import { Calculator } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { kcal } from "@/lib/format";

export type TargetDraft = { kcal: string; protein_g: string; carbs_g: string; fat_g: string; fiber_g: string };
export const emptyDraft = (): TargetDraft => ({ kcal: "", protein_g: "", carbs_g: "", fat_g: "", fiber_g: "" });
export const draftFrom = (t: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number } | null | undefined): TargetDraft =>
  t ? { kcal: String(Math.round(t.kcal)), protein_g: String(Math.round(t.protein_g)), carbs_g: String(Math.round(t.carbs_g)), fat_g: String(Math.round(t.fat_g)), fiber_g: String(Math.round(t.fiber_g)) } : emptyDraft();
export const draftValid = (d: TargetDraft) => Number(d.kcal) >= 800 && ["protein_g", "carbs_g", "fat_g", "fiber_g"].every((k) => d[k as keyof TargetDraft] !== "" && Number(d[k as keyof TargetDraft]) >= 0);
export const draftJson = (d: TargetDraft) => ({ kcal: Number(d.kcal), protein_g: Number(d.protein_g), carbs_g: Number(d.carbs_g), fat_g: Number(d.fat_g), fiber_g: Number(d.fiber_g) });

const FIELDS = [
  { k: "kcal", l: "Energy", u: "kcal" }, { k: "protein_g", l: "Protein", u: "g", c: "var(--protein)" }, { k: "carbs_g", l: "Carbs", u: "g", c: "var(--carbs)" },
  { k: "fat_g", l: "Fat", u: "g", c: "var(--fat)" }, { k: "fiber_g", l: "Fibre", u: "g", c: "var(--fiber)" },
] as const;

/** One row of editable targets with a live check that macros add up to the energy figure. */
export function TargetsRow({ label, value, onChange, suggestion, onUseSuggestion }: {
  label: string; value: TargetDraft; onChange: (d: TargetDraft) => void; suggestion?: { kcal: number } | null; onUseSuggestion?: () => void;
}) {
  const macroKcal = Number(value.protein_g) * 4 + Number(value.carbs_g) * 4 + Number(value.fat_g) * 9;
  const off = value.kcal ? macroKcal - Number(value.kcal) : 0;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[14px] font-medium">{label}</span>
        {suggestion && onUseSuggestion && (
          <Button size="sm" variant="ghost" onClick={onUseSuggestion}><Calculator size={14} />Use calculated ({kcal(suggestion.kcal)})</Button>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {FIELDS.map((f) => (
          <label key={f.k} className="flex flex-col gap-1">
            <span className="text-[12px] text-ink-3 flex items-center gap-1.5">
              {"c" in f && <span className="size-2 rounded-[3px]" style={{ background: f.c }} />}{f.l}
            </span>
            <Input inputMode="decimal" type="number" suffix={f.u} value={value[f.k]} onChange={(e) => onChange({ ...value, [f.k]: e.target.value })} />
          </label>
        ))}
      </div>
      {value.kcal && Math.abs(off) > 60 && (
        <p className="text-[12px] text-ink-3 num">Macros add up to {kcal(macroKcal)} kcal ({off > 0 ? "+" : "−"}{kcal(Math.abs(off))} vs energy target).</p>
      )}
    </div>
  );
}
