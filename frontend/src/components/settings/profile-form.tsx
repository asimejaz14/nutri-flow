"use client";

import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { Segmented } from "@/components/ui/tabs";
import { KG_PER_LB } from "@/lib/format";
import type { Profile } from "@/lib/types";

export type ProfileDraft = Pick<Profile, "name" | "birth_date" | "sex" | "height_cm" | "current_weight_kg" | "target_weight_kg" | "goal" | "activity_level" | "unit_system">;

export const ACTIVITY: { value: Profile["activity_level"]; label: string; hint: string }[] = [
  { value: "sedentary", label: "Mostly sitting", hint: "Desk job, little walking" },
  { value: "light", label: "Lightly active", hint: "Some walking, 1–2 workouts a week" },
  { value: "moderate", label: "Moderately active", hint: "3–4 workouts a week" },
  { value: "active", label: "Very active", hint: "5–6 hard sessions a week" },
  { value: "very_active", label: "Athlete level", hint: "Twice-daily training or physical job" },
];

export const GOALS: { value: Profile["goal"]; label: string }[] = [
  { value: "fat_loss", label: "Lose fat" },
  { value: "maintenance", label: "Maintain" },
  { value: "muscle_gain", label: "Build muscle" },
];

export function toDraft(p: Profile | undefined): ProfileDraft {
  return {
    name: p?.name ?? "",
    birth_date: p?.birth_date ?? null,
    sex: p?.sex ?? null,
    height_cm: p?.height_cm ?? null,
    current_weight_kg: p?.current_weight_kg ?? null,
    target_weight_kg: p?.target_weight_kg ?? null,
    goal: p?.goal ?? "maintenance",
    activity_level: p?.activity_level ?? "moderate",
    unit_system: p?.unit_system ?? "metric",
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Weight/height inputs keep metric internally and convert only for display. */
function MeasureInput({ kg, imperial, onChange, kind }: { kg: number | null; imperial: boolean; onChange: (v: number | null) => void; kind: "weight" | "height" }) {
  const toDisplay = (v: number | null) => (v == null ? "" : String(kind === "weight" ? r1(imperial ? v / KG_PER_LB : v) : r1(imperial ? v / 2.54 : v)));
  const [text, setText] = useState(toDisplay(kg));
  const [lastImperial, setLastImperial] = useState(imperial);
  if (lastImperial !== imperial) {
    setLastImperial(imperial);
    setText(toDisplay(kg));
  }
  return (
    <Input
      inputMode="decimal"
      type="number"
      step="0.1"
      value={text}
      suffix={kind === "weight" ? (imperial ? "lb" : "kg") : imperial ? "in" : "cm"}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (!e.target.value || !Number.isFinite(n)) return onChange(null);
        onChange(kind === "weight" ? (imperial ? n * KG_PER_LB : n) : imperial ? n * 2.54 : n);
      }}
    />
  );
}

export function ProfileForm({ value, onChange, showName = true }: { value: ProfileDraft; onChange: (v: ProfileDraft) => void; showName?: boolean }) {
  const set = <K extends keyof ProfileDraft>(k: K, v: ProfileDraft[K]) => onChange({ ...value, [k]: v });
  const imperial = value.unit_system === "imperial";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {showName ? (
        <Field label="Name" className="sm:col-span-2">
          <Input value={value.name} onChange={(e) => set("name", e.target.value)} autoComplete="given-name" />
        </Field>
      ) : null}
      <Field label="Units" className="sm:col-span-2">
        <Segmented
          label="Units"
          value={value.unit_system}
          onChange={(v) => set("unit_system", v)}
          options={[
            { value: "metric", label: "kg · cm" },
            { value: "imperial", label: "lb · in" },
          ]}
          className="self-start"
        />
      </Field>
      <Field label="Sex" hint="Used only for the energy estimate.">
        <Select value={value.sex ?? ""} onChange={(e) => set("sex", (e.target.value || null) as ProfileDraft["sex"])}>
          <option value="">Prefer not to say</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="other">Other</option>
        </Select>
      </Field>
      <Field label="Date of birth">
        <Input type="date" value={value.birth_date ?? ""} onChange={(e) => set("birth_date", e.target.value || null)} />
      </Field>
      <Field label="Height">
        <MeasureInput kind="height" kg={value.height_cm} imperial={imperial} onChange={(v) => set("height_cm", v)} />
      </Field>
      <Field label="Current weight">
        <MeasureInput kind="weight" kg={value.current_weight_kg} imperial={imperial} onChange={(v) => set("current_weight_kg", v)} />
      </Field>
      <Field label="Goal">
        <Segmented label="Goal" value={value.goal} onChange={(v) => set("goal", v)} options={GOALS} className="w-full" />
      </Field>
      <Field label="Target weight (optional)">
        <MeasureInput kind="weight" kg={value.target_weight_kg} imperial={imperial} onChange={(v) => set("target_weight_kg", v)} />
      </Field>
      <Field label="Activity" className="sm:col-span-2" hint={ACTIVITY.find((a) => a.value === value.activity_level)?.hint}>
        <Select value={value.activity_level} onChange={(e) => set("activity_level", e.target.value as ProfileDraft["activity_level"])}>
          {ACTIVITY.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
