"use client";

import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { fmt, NUTRIENTS } from "@/lib/format";
import type { Profile, Targets, TargetsResponse } from "@/lib/types";

export interface TargetsDraft {
  default: Targets;
  gym: Targets;
  rest: Targets;
  use_day_types: boolean;
}

const KEYS = NUTRIENTS.map((n) => n.key) as (keyof Targets)[];
const pick = (t: Partial<Targets> | null | undefined, fallback: Targets): Targets =>
  Object.fromEntries(KEYS.map((k) => [k, t?.[k] != null ? Math.round(Number(t[k])) : fallback[k]])) as Targets;

const BLANK: Targets = { energy_kcal: 2000, protein_g: 120, carbs_g: 220, fat_g: 65, fiber_g: 30 };

export function draftFrom(t: TargetsResponse | undefined, est: Profile["estimates"]): TargetsDraft {
  const s = est?.suggested;
  const def = pick(t?.current.default, s ? pick(s.default, BLANK) : BLANK);
  return {
    default: def,
    gym: pick(t?.current.gym, s ? pick(s.gym, def) : def),
    rest: pick(t?.current.rest, s ? pick(s.rest, def) : def),
    use_day_types: t ? t.use_day_types : true,
  };
}

export function macroKcal(t: Targets) {
  return t.protein_g * 4 + t.carbs_g * 4 + t.fat_g * 9;
}

export function TargetsEditor({ value, onChange, estimates }: { value: TargetsDraft; onChange: (v: TargetsDraft) => void; estimates: Profile["estimates"] }) {
  const cols: ("default" | "gym" | "rest")[] = value.use_day_types ? ["gym", "rest", "default"] : ["default"];
  const colLabel = { default: value.use_day_types ? "Fallback" : "Every day", gym: "Gym days", rest: "Rest days" };
  const set = (col: "default" | "gym" | "rest", k: keyof Targets, v: number) => onChange({ ...value, [col]: { ...value[col], [k]: v } });

  return (
    <div className="flex flex-col gap-4">
      {estimates ? (
        <div className="flex flex-col gap-3 rounded-block border border-line bg-surface-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p>
              Estimated <span className="font-semibold">BMR {fmt(estimates.bmr)}</span> and <span className="font-semibold">maintenance {fmt(estimates.tdee)} kcal</span>.
            </p>
            <p className="mt-0.5 text-xs text-muted">{estimates.method} These are starting points, not prescriptions. Adjust as you learn how your body responds.</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            icon={<Wand2 className="size-3.5" />}
            onClick={() =>
              onChange({
                ...value,
                default: pick(estimates.suggested.default, BLANK),
                gym: pick(estimates.suggested.gym, BLANK),
                rest: pick(estimates.suggested.rest, BLANK),
              })
            }
          >
            Use suggested
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted">Add your height, weight and date of birth in your profile to get suggested numbers.</p>
      )}

      <label className="flex items-center justify-between gap-4 rounded-block border border-line px-4 py-3">
        <span>
          <span className="block text-sm font-semibold">Different targets on gym and rest days</span>
          <span className="block text-xs text-muted">Usually more carbs on training days, a little less energy on rest days.</span>
        </span>
        <Switch label="Different targets on gym and rest days" checked={value.use_day_types} onChange={(v) => onChange({ ...value, use_day_types: v })} />
      </label>

      <div className="overflow-x-auto">
        <table className="tnum w-full min-w-[22rem] text-sm">
          <thead>
            <tr>
              <th className="pb-2 text-left text-xs font-medium text-muted" />
              {cols.map((c) => (
                <th key={c} className="pb-2 text-left text-xs font-semibold text-ink-2">
                  {colLabel[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {NUTRIENTS.map((n) => (
              <tr key={n.key}>
                <th scope="row" className="py-1 pr-3 text-left text-xs font-semibold" style={{ color: n.key === "energy_kcal" ? undefined : n.color }}>
                  {n.label}
                </th>
                {cols.map((c) => (
                  <td key={c} className="py-1 pr-2">
                    <div className="relative">
                      <input
                        aria-label={`${n.label}, ${colLabel[c]}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={Number.isFinite(value[c][n.key as keyof Targets]) ? value[c][n.key as keyof Targets] : ""}
                        onChange={(e) => set(c, n.key as keyof Targets, e.target.value === "" ? NaN : Number(e.target.value))}
                        className="h-10 w-full rounded-ctl border border-line-strong bg-surface pl-3 pr-10 text-sm font-semibold focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-2xs text-muted">{n.unit}</span>
                    </div>
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="pt-2 text-2xs text-muted">From macros</td>
              {cols.map((c) => {
                const mk = macroKcal(value[c]);
                const off = Math.abs(mk - value[c].energy_kcal) / (value[c].energy_kcal || 1) > 0.15;
                return (
                  <td key={c} className={cn("pt-2 text-2xs", off ? "font-semibold text-warn" : "text-muted")}>
                    ≈ {fmt(mk)} kcal{off ? " — doesn't match" : ""}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      {value.use_day_types ? <p className="text-2xs text-muted">The fallback applies if a gym or rest target is ever turned off.</p> : null}
    </div>
  );
}

export function targetsPayload(v: TargetsDraft, effective_from?: string) {
  return {
    default: v.default,
    gym: v.use_day_types ? v.gym : null,
    rest: v.use_day_types ? v.rest : null,
    use_day_types: v.use_day_types,
    ...(effective_from ? { effective_from } : {}),
  };
}
