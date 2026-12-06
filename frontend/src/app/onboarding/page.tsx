"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Barbell } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LogoMark, Wordmark } from "@/components/app/logo";
import { draftFrom, draftJson, draftValid, TargetsRow, type TargetDraft } from "@/components/app/targets-editor";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { api, tokens } from "@/lib/api";
import { WEEKDAYS_SHORT } from "@/lib/dates";
import { ACTIVITY_LABEL, GOAL_LABEL, kcal } from "@/lib/format";
import { errorText, qk, useProfile } from "@/lib/queries";

type Suggest = Record<"default" | "gym" | "rest", { bmr: number; tdee: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number }>;

export default function Onboarding() {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => { if (!tokens.access) router.replace("/login"); }, [router]);
  const profile = useProfile();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [p, setP] = useState({ display_name: "", sex: "male", birth_date: "", height_cm: "", current_weight_kg: "", target_weight_kg: "", goal: "maintenance", activity_level: "moderate" });
  const [gym, setGym] = useState<number[]>([0, 2, 4]);
  const [split, setSplit] = useState(true);
  const [targets, setTargets] = useState<Record<"default" | "gym" | "rest", TargetDraft>>({ default: draftFrom(null), gym: draftFrom(null), rest: draftFrom(null) });
  useEffect(() => {
    if (profile.data) {
      setP((s) => ({ ...s, display_name: profile.data.display_name || s.display_name }));
    }
  }, [profile.data]);

  const saveProfile = useMutation({
    mutationFn: async () => {
      await api("/profile", { method: "PUT", json: {
        display_name: p.display_name, sex: p.sex, birth_date: p.birth_date || null, height_cm: Number(p.height_cm) || null,
        current_weight_kg: Number(p.current_weight_kg) || null, target_weight_kg: Number(p.target_weight_kg) || null, goal: p.goal, activity_level: p.activity_level,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      } });
      await api("/schedule", { method: "PUT", json: [0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, day_type: gym.includes(w) ? "gym" : "rest", workout_time: null })) });
      return api<Suggest>("/targets/suggest");
    },
    onSuccess: (s) => {
      setTargets({ default: draftFrom(s.default), gym: draftFrom(s.gym), rest: draftFrom(s.rest) });
      go(2);
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const suggest = useQuery({ queryKey: ["suggest-onboarding"], queryFn: () => api<Suggest>("/targets/suggest"), enabled: step === 2, retry: false });

  const finish = useMutation({
    mutationFn: async () => {
      const body = [{ day_type: "default", ...draftJson(targets.default), source: "calculated" }];
      if (split) body.push({ day_type: "gym", ...draftJson(targets.gym), source: "calculated" }, { day_type: "rest", ...draftJson(targets.rest), source: "calculated" });
      await api("/targets", { method: "POST", json: body });
      await api("/profile", { method: "PUT", json: { onboarding_complete: true } });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.profile });
      router.replace("/today");
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const go = (s: number) => { setDir(s > step ? 1 : -1); setStep(s); };
  const aboutValid = p.birth_date && Number(p.height_cm) > 50 && Number(p.current_weight_kg) > 20;
  const targetsValid = draftValid(targets.default) && (!split || (draftValid(targets.gym) && draftValid(targets.rest)));
  const steps = ["About you", "Goal & training", "Daily targets"];

  return (
    <div className="min-h-dvh flex flex-col canvas-glow">
      <header className="px-6 md:px-10 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5"><LogoMark size={26} /><Wordmark className="text-[16px]" /></div>
        <ol className="flex items-center gap-2" aria-label="Progress">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              <span className={cn("h-1.5 rounded-full transition-all duration-300", i === step ? "w-8 bg-accent" : i < step ? "w-4 bg-accent/50" : "w-4 bg-line-strong")} />
            </li>
          ))}
        </ol>
      </header>
      <main className="flex-1 flex items-start md:items-center justify-center px-6 pb-16">
        <div className="w-full max-w-[640px]">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div key={step} custom={dir}
              initial={{ opacity: 0, x: dir * 24, filter: "blur(3px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} exit={{ opacity: 0, x: dir * -16, filter: "blur(2px)", transition: { duration: 0.14 } }}
              transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1] }}>
              <p className="label-caps mb-3">Step {step + 1} of 3 · {steps[step]}</p>
              {step === 0 && (
                <div className="flex flex-col gap-6">
                  <h1 className="display text-[36px] md:text-[48px] leading-[1.02] font-normal tracking-[-0.045em]">Let&apos;s set up your profile.</h1>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <Field label="Name" className="sm:col-span-2"><Input value={p.display_name} onChange={(e) => setP({ ...p, display_name: e.target.value })} /></Field>
                    <Field label="Sex" hint="Used for the BMR equation."><Segmented value={p.sex} onChange={(v) => setP({ ...p, sex: v })} className="w-full" options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} /></Field>
                    <Field label="Date of birth"><Input type="date" value={p.birth_date} onChange={(e) => setP({ ...p, birth_date: e.target.value })} /></Field>
                    <Field label="Height"><Input inputMode="decimal" type="number" suffix="cm" value={p.height_cm} onChange={(e) => setP({ ...p, height_cm: e.target.value })} /></Field>
                    <Field label="Current weight"><Input inputMode="decimal" type="number" step="0.1" suffix="kg" value={p.current_weight_kg} onChange={(e) => setP({ ...p, current_weight_kg: e.target.value })} /></Field>
                    <Field label="Target weight" optional><Input inputMode="decimal" type="number" step="0.1" suffix="kg" value={p.target_weight_kg} onChange={(e) => setP({ ...p, target_weight_kg: e.target.value })} /></Field>
                  </div>
                  <div className="flex justify-end"><Button variant="primary" size="lg" disabled={!aboutValid} onClick={() => go(1)}>Continue <ArrowRight size={16} weight="bold" /></Button></div>
                </div>
              )}
              {step === 1 && (
                <div className="flex flex-col gap-6">
                  <h1 className="display text-[36px] md:text-[48px] leading-[1.02] font-normal tracking-[-0.045em]">What are you working towards?</h1>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(Object.keys(GOAL_LABEL) as (keyof typeof GOAL_LABEL)[]).map((g) => (
                      <button key={g} onClick={() => setP({ ...p, goal: g })}
                        className={cn("pressable card p-5 text-left transition-shadow", p.goal === g ? "ring-2 ring-ink bg-accent-soft" : "hover:shadow-[var(--shadow-2)]")}>
                        <div className="text-[15px] font-medium">{GOAL_LABEL[g]}</div>
                        <div className="text-[12px] text-ink-3 mt-1">{g === "fat_loss" ? "≈20% below maintenance" : g === "muscle_gain" ? "≈10% above maintenance" : "Eat at maintenance"}</div>
                      </button>
                    ))}
                  </div>
                  <Field label="Activity level (outside of planned workouts)">
                    <Select value={p.activity_level} onChange={(e) => setP({ ...p, activity_level: e.target.value })}>
                      {Object.entries(ACTIVITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select>
                  </Field>
                  <Field label="Gym days" hint="Gym and rest days can have different targets.">
                    <div className="flex gap-1.5 flex-wrap">
                      {WEEKDAYS_SHORT.map((d, i) => {
                        const on = gym.includes(i);
                        return (
                          <button key={d} aria-pressed={on} onClick={() => setGym(on ? gym.filter((x) => x !== i) : [...gym, i])}
                            className={cn("pressable size-12 rounded-full text-[13px] font-bold inline-flex items-center justify-center",
                              on ? "bg-accent text-accent-ink" : "bg-surface text-ink-2 shadow-[var(--shadow-1)] hover:bg-surface-2")}>
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                  <div className="flex justify-between">
                    <Button variant="ghost" onClick={() => go(0)}><ArrowLeft size={16} />Back</Button>
                    <Button variant="primary" size="lg" loading={saveProfile.isPending} onClick={() => saveProfile.mutate()}>Calculate targets <ArrowRight size={16} weight="bold" /></Button>
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="flex flex-col gap-6">
                  <div>
                    <h1 className="display text-[36px] md:text-[48px] leading-[1.02] font-normal tracking-[-0.045em]">Your daily targets</h1>
                    {suggest.data && (
                      <p className="text-[14px] text-ink-2 mt-2 num">
                        BMR ≈ {kcal(suggest.data.default.bmr)} kcal · maintenance (TDEE) ≈ {kcal(suggest.data.default.tdee)} kcal. These are estimates — adjust freely.
                      </p>
                    )}
                  </div>
                  <label className="flex items-center gap-2.5 text-[14px] cursor-pointer">
                    <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} className="size-4 accent-[var(--accent)]" />
                    <Barbell size={16} className="text-ink-3" /> Use different targets on gym and rest days
                  </label>
                  <div className="card p-5 flex flex-col gap-6">
                    <TargetsRow label={split ? "Default" : "Every day"} value={targets.default} onChange={(d) => setTargets({ ...targets, default: d })} />
                    {split && <TargetsRow label="Gym days" value={targets.gym} onChange={(d) => setTargets({ ...targets, gym: d })} />}
                    {split && <TargetsRow label="Rest days" value={targets.rest} onChange={(d) => setTargets({ ...targets, rest: d })} />}
                  </div>
                  <div className="flex justify-between">
                    <Button variant="ghost" onClick={() => go(1)}><ArrowLeft size={16} />Back</Button>
                    <Button variant="primary" size="lg" disabled={!targetsValid} loading={finish.isPending} onClick={() => finish.mutate()}>Start using NutriLoop</Button>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
