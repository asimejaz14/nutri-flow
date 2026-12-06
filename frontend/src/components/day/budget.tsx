"use client";
import { Barbell, Couch, Target } from "@phosphor-icons/react";
import { RingStack } from "@/components/charts/rings";
import { MacroTile } from "@/components/charts/macro-tile";
import { AnimatedNumber } from "@/components/ui/misc";
import { grams, kcal, MACROS } from "@/lib/format";
import type { Day } from "@/lib/types";

/** Hero: oversized remaining-energy numeral beside concentric nutrient rings. */
export function DayHero({ day, greeting, onEditTargets }: { day: Day; greeting?: React.ReactNode; onEditTargets?: () => void }) {
  const t = day.targets;
  const remaining = t ? t.kcal - day.consumed.kcal : null;
  const over = remaining != null && remaining < 0;
  const rings = [
    { key: "kcal", label: "Energy", color: "var(--ink)", consumed: day.consumed.kcal, planned: day.upcoming.kcal, target: t?.kcal ?? null },
    { key: "protein_g", label: "Protein", color: "var(--protein)", consumed: day.consumed.protein_g, planned: day.upcoming.protein_g, target: t?.protein_g ?? null },
    { key: "carbs_g", label: "Carbs", color: "var(--carbs)", consumed: day.consumed.carbs_g, planned: day.upcoming.carbs_g, target: t?.carbs_g ?? null },
    { key: "fat_g", label: "Fat", color: "var(--fat)", consumed: day.consumed.fat_g, planned: day.upcoming.fat_g, target: t?.fat_g ?? null },
  ];
  return (
    <section aria-label="Daily budget" className="@container card relative overflow-hidden p-6 md:p-8">
      {/* Layout follows the card's own width (container query), not the viewport: side-by-side only when both fit. */}
      <div className="flex flex-col @[700px]:flex-row @[700px]:items-center gap-8">
      <div className="flex-1 min-w-0">
        {greeting && <div className="text-[15px] text-ink-3 mb-1">{greeting}</div>}
        <div className="flex items-start gap-3">
          {remaining == null ? (
            <AnimatedNumber value={day.consumed.kcal} className="display shrink-0 text-[clamp(64px,15cqi,112px)] @[700px]:text-[clamp(72px,11cqi,112px)] leading-[0.9] font-extralight tracking-[-0.06em]" />
          ) : (
            <AnimatedNumber value={Math.abs(remaining)} className={`display shrink-0 text-[clamp(64px,15cqi,112px)] @[700px]:text-[clamp(72px,11cqi,112px)] leading-[0.9] font-extralight tracking-[-0.06em] ${over ? "text-[color-mix(in_oklch,var(--warn)_80%,var(--ink))]" : ""}`} />
          )}
          <div className="pt-3 md:pt-5 leading-none shrink-0">
            <div className="display text-[18px] font-semibold tracking-[-0.01em]">KCAL</div>
            <div className="label-caps !text-ink-2 mt-1">{remaining == null ? "eaten" : over ? "over" : "remaining"}</div>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Chip><span className="num font-bold">{kcal(day.consumed.kcal)}</span> eaten{t ? <span className="text-ink-3"> of {kcal(t.kcal)}</span> : null}</Chip>
          <Chip dashed><span className="num font-bold">{kcal(day.upcoming.kcal)}</span> still planned</Chip>
          <Chip>
            {day.day_type === "gym" ? <Barbell size={14} weight="bold" /> : <Couch size={14} weight="bold" />}
            {day.day_type === "gym" ? "Gym day" : "Rest day"}
          </Chip>
          {onEditTargets && (
            <button onClick={onEditTargets} className="pressable inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-[12.5px] font-bold bg-ink text-on-ink hover:opacity-90">
              <Target size={14} weight="bold" />{t ? "Targets" : "Set targets"}
            </button>
          )}
        </div>
        {t && (
          <p className="mt-4 text-[12.5px] text-ink-3 num">
            Projected end of day <span className={day.projected.kcal > t.kcal * 1.05 ? "text-ink font-bold" : "text-ink-2 font-semibold"}>{kcal(day.projected.kcal)} kcal</span>
            {" · "}protein {grams(day.projected.protein_g, 0)} / {grams(t.protein_g, 0)} g
          </p>
        )}
        {!t && <p className="mt-4 text-[13px] text-ink-3">Set your daily targets to see what&apos;s left.</p>}
      </div>
      <div className="flex items-center gap-5 self-center shrink-0">
        <RingStack rings={rings} size={236}>
          <div className="flex flex-col items-center">
            <span className="display text-[13px] font-medium text-ink-3">eaten</span>
            <span className="display text-[34px] font-light leading-none tracking-[-0.04em]">{t ? `${Math.round((day.consumed.kcal / t.kcal) * 100)}%` : kcal(day.consumed.kcal)}</span>
          </div>
        </RingStack>
        <ul className="hidden sm:flex flex-col gap-3">
          {rings.map((r) => (
            <li key={r.key} className="flex items-center gap-2.5">
              <span className="size-2.5 rounded-full" style={{ background: r.color }} />
              <div className="leading-tight">
                <div className="text-[11.5px] font-bold text-ink-3">{r.label}</div>
                <div className="num text-[13px] font-semibold">{r.key === "kcal" ? kcal(r.consumed) : grams(r.consumed, 0)}<span className="text-ink-3 font-medium">/{r.target != null ? (r.key === "kcal" ? kcal(r.target) : `${grams(r.target, 0)}g`) : "—"}</span></div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      </div>
    </section>
  );
}

function Chip({ children, dashed }: { children: React.ReactNode; dashed?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-[12.5px] font-medium ${dashed ? "border border-dashed border-line-strong text-ink-2" : "bg-surface-2 text-ink-2"}`}>
      {children}
    </span>
  );
}

export function MacroTiles({ day }: { day: Day }) {
  return (
    <section aria-label="Macronutrients" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {MACROS.map((m) => (
        <MacroTile key={m.key} k={m.key} label={m.label} consumed={day.consumed[m.key]} upcoming={day.upcoming[m.key]} target={day.targets?.[m.key]} />
      ))}
    </section>
  );
}
