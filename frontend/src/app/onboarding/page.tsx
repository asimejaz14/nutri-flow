"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, NotebookPen } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ProfileForm, toDraft, type ProfileDraft } from "@/components/settings/profile-form";
import { ScheduleEditor } from "@/components/settings/schedule-editor";
import { draftFrom, macroKcal, TargetsEditor, targetsPayload, type TargetsDraft } from "@/components/settings/targets-editor";
import { LogoMark } from "@/components/shell/app-shell";
import { AuthGate } from "@/components/shell/auth-gate";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { qk, useMe, useProfile, useSchedule, useTargets } from "@/lib/queries";
import type { Profile, ScheduleDay } from "@/lib/types";

const STEPS = ["About you", "Daily targets", "Training days", "Your plan"];

export default function OnboardingPage() {
  return (
    <AuthGate requireOnboarded={false}>
      <Wizard />
    </AuthGate>
  );
}

function Wizard() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const profile = useProfile();
  const targets = useTargets();
  const schedule = useSchedule();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState<ProfileDraft | null>(null);
  const [estimates, setEstimates] = useState<Profile["estimates"]>(null);
  const [t, setT] = useState<TargetsDraft | null>(null);
  const [s, setS] = useState<ScheduleDay[] | null>(null);

  useEffect(() => {
    if (profile.data && !p) {
      setP({ ...toDraft(profile.data), name: profile.data.name || me?.name || "" });
      setEstimates(profile.data.estimates);
    }
  }, [profile.data, p, me]);
  useEffect(() => {
    if (schedule.data && !s) setS(schedule.data);
  }, [schedule.data, s]);

  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(n);
    window.scrollTo({ top: 0 });
  };

  async function next() {
    setBusy(true);
    try {
      if (step === 0 && p) {
        const saved = await api.put<Profile>("/profile", p);
        qc.setQueryData(qk.profile, saved);
        setEstimates(saved.estimates);
        // Seed the targets step from fresh estimates unless the user already has targets.
        setT((cur) => cur ?? draftFrom(targets.data?.current.default ? targets.data : undefined, saved.estimates));
      }
      if (step === 1 && t) {
        for (const col of t.use_day_types ? (["default", "gym", "rest"] as const) : (["default"] as const)) {
          const v = t[col];
          if (Object.values(v).some((x) => !Number.isFinite(x))) throw new Error("Fill in every target.");
          const mk = macroKcal(v);
          if (mk > v.energy_kcal * 1.25 || mk < v.energy_kcal * 0.6) throw new Error("Protein, carbs and fat don't add up to roughly the energy target. Adjust them so they match.");
        }
        await api.put("/targets", targetsPayload(t));
        qc.invalidateQueries({ queryKey: qk.targets });
      }
      if (step === 2 && s) {
        await api.put("/schedule", s);
        qc.invalidateQueries({ queryKey: qk.schedule });
      }
      go(step + 1);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function finish(dest: string) {
    setBusy(true);
    try {
      await api.put("/profile", { ...p, onboarded: true });
      await qc.invalidateQueries({ queryKey: qk.me });
      await qc.refetchQueries({ queryKey: qk.me });
      router.replace(dest);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  const ready = p && s;

  return (
    <div className="mx-auto flex min-h-dvh max-w-[680px] flex-col px-5 pb-10 pt-6 sm:px-8 sm:pt-10">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-extrabold tracking-tight">
          <LogoMark /> NutriLoop
        </span>
        <span className="tnum text-xs text-muted">
          Step {step + 1} of {STEPS.length}
        </span>
      </div>
      <ol className="mt-6 grid grid-cols-4 gap-1.5" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined}>
            <div className="h-1 overflow-hidden rounded-full bg-ink/[0.08]">
              <motion.div className="h-full bg-accent" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ type: "spring", stiffness: 200, damping: 30 }} />
            </div>
            <span className={cn("mt-1.5 hidden text-2xs font-semibold sm:block", i === step ? "text-ink" : "text-faint")}>{label}</span>
          </li>
        ))}
      </ol>

      <div className="relative mt-10 flex-1">
        {!ready ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -16 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
            >
              {step === 0 ? (
                <Step title={`Nice to meet you${p.name ? `, ${p.name.split(" ")[0]}` : ""}.`} lead="A few details let NutriLoop estimate your energy needs. You can skip anything and set targets by hand.">
                  <ProfileForm value={p} onChange={setP} />
                </Step>
              ) : null}
              {step === 1 ? (
                <Step title="Your daily targets" lead="These set the size of each day's budget. Change them any time — past days keep the targets they had.">
                  {t ? <TargetsEditor value={t} onChange={setT} estimates={estimates} /> : <Skeleton className="h-60" />}
                </Step>
              ) : null}
              {step === 2 ? (
                <Step title="Which days do you train?" lead="Gym days get gym targets. You can flip any single day from the Today screen.">
                  <ScheduleEditor value={s} onChange={setS} />
                </Step>
              ) : null}
              {step === 3 ? (
                <Step title="How do you want to start?" lead="Plans put your meals on the Today screen in advance. Logging alone works too.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Choice icon={<CalendarDays />} title="Build a meal plan" body="Set up daily or weekly meals, with separate gym and rest days." onClick={() => finish("/plans?new=1")} disabled={busy} />
                    <Choice icon={<NotebookPen />} title="Just log as I go" body="Start with an empty day and log foods as you eat them." onClick={() => finish("/")} disabled={busy} />
                  </div>
                </Step>
              ) : null}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {step < 3 ? (
        <div className="sticky bottom-0 -mx-5 mt-8 flex items-center justify-between gap-3 border-t border-line bg-paper/90 px-5 py-4 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0">
          <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => go(step - 1)} disabled={step === 0}>
            Back
          </Button>
          <Button variant="primary" size="lg" iconRight={<ArrowRight className="size-4" />} loading={busy} onClick={next} disabled={!ready}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Step({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) {
  return (
    <section>
      <h1 className="text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">{title}</h1>
      <p className="mt-2 max-w-prose text-sm text-muted">{lead}</p>
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Choice({ icon, title, body, onClick, disabled }: { icon: React.ReactNode; title: string; body: string; onClick: () => void; disabled?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      disabled={disabled}
      className="group flex flex-col items-start gap-3 rounded-panel border border-line bg-surface p-5 text-left transition-colors hover:border-accent-line disabled:opacity-60"
    >
      <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent [&>svg]:size-5">{icon}</span>
      <span>
        <span className="block font-bold">{title}</span>
        <span className="mt-1 block text-sm text-muted">{body}</span>
      </span>
    </motion.button>
  );
}
