"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DownloadSimple, Moon, Plus, SignOut, Sun, Trash, UploadSimple, Monitor, PencilSimple, Check } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { HouseholdEditor } from "@/components/app/household-editor";
import { ACCENTS, applyTheme } from "@/components/app/theme";
import { switchTheme } from "@/components/app/theme-toggle";
import { draftFrom, draftJson, draftValid, TargetsRow, type TargetDraft } from "@/components/app/targets-editor";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { Mark } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { api, download, tokens } from "@/lib/api";
import { shortDate, WEEKDAYS } from "@/lib/dates";
import { ACTIVITY_LABEL, GOAL_LABEL, kcal } from "@/lib/format";
import { errorText, qk, useFoodCategories, useMealCategories, useProfile, useSchedule, useTargets } from "@/lib/queries";
import type { Profile, ThemePrefs } from "@/lib/types";
import { MacroName } from "@/components/charts/macro-bar";

const SECTIONS = [
  ["profile", "Profile"], ["targets", "Targets"], ["household", "Household"], ["schedule", "Training schedule"], ["categories", "Categories"], ["appearance", "Appearance"], ["data", "Data & account"],
] as const;

export default function SettingsPage() {
  const [active, setActive] = useState<string>("profile");
  useEffect(() => {
    const obs = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: "-96px 0px -60% 0px" });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, []);
  return (
    <>
      <PageHeader eyebrow="Settings" title="Make it yours" />
      <Page>
        <div className="grid gap-10 lg:grid-cols-[180px_minmax(0,1fr)]">
          <nav className="hidden lg:block sticky top-24 self-start">
            <ul className="flex flex-col gap-0.5">
              {SECTIONS.map(([id, l]) => (
                <li key={id}>
                  <a href={`#${id}`} className={cn("relative block h-8 leading-8 px-3 rounded-[7px] text-[13px] transition-colors", active === id ? "text-ink font-medium" : "text-ink-3 hover:text-ink")}>
                    {active === id && <motion.span layoutId="settings-nav" className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-accent" />}
                    {l}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex flex-col gap-12 min-w-0 max-w-[820px]">
            <ProfileSection />
            <TargetsSection />
            <Section id="household" title="Household" desc="People you cook for. Only you have targets — everyone else just scales how much to cook, based on your planned portions.">
              <HouseholdEditor />
            </Section>
            <ScheduleSection />
            <CategoriesSection />
            <AppearanceSection />
            <DataSection />
          </div>
        </div>
      </Page>
    </>
  );
}

function Section({ id, title, desc, children }: { id: string; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="text-[17px] font-semibold tracking-[-0.015em]">{title}</h2>
      {desc && <p className="text-[13px] text-ink-3 mt-1 max-w-[62ch] leading-relaxed">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Profile>) => api<Profile>("/profile", { method: "PUT", json: body }),
    onSuccess: (p) => { qc.setQueryData(qk.profile, p); },
    onError: (e) => toast.error(errorText(e)),
  });
}

function ProfileSection() {
  const profile = useProfile();
  const save = useSaveProfile();
  const p = profile.data!;
  const [f, setF] = useState({
    display_name: p.display_name, sex: p.sex ?? "male", birth_date: p.birth_date ?? "", height_cm: p.height_cm?.toString() ?? "",
    current_weight_kg: p.current_weight_kg?.toString() ?? "", target_weight_kg: p.target_weight_kg?.toString() ?? "", goal: p.goal, activity_level: p.activity_level,
    unit_system: p.unit_system, timezone: p.timezone,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = () => save.mutate({
    display_name: f.display_name, sex: f.sex as Profile["sex"], birth_date: f.birth_date || null, height_cm: Number(f.height_cm) || null,
    current_weight_kg: Number(f.current_weight_kg) || null, target_weight_kg: Number(f.target_weight_kg) || null, goal: f.goal, activity_level: f.activity_level,
    unit_system: f.unit_system, timezone: f.timezone,
  }, { onSuccess: () => toast.success("Profile saved", { description: "Changes are recorded in your profile history; past days are not rewritten." }) });
  return (
    <Section id="profile" title="Profile" desc="Used to estimate your energy needs. Weight updates automatically when you record a weigh-in.">
      <div className="card p-5 md:p-6 grid sm:grid-cols-2 gap-4">
        <Field label="Name"><Input value={f.display_name} onChange={set("display_name")} /></Field>
        <Field label="Sex"><Select value={f.sex} onChange={set("sex")}><option value="male">Male</option><option value="female">Female</option></Select></Field>
        <Field label="Date of birth" hint={p.age ? `${p.age} years` : undefined}><Input type="date" value={f.birth_date} onChange={set("birth_date")} /></Field>
        <Field label="Height"><Input inputMode="decimal" type="number" suffix="cm" value={f.height_cm} onChange={set("height_cm")} /></Field>
        <Field label="Current weight"><Input inputMode="decimal" type="number" step="0.1" suffix="kg" value={f.current_weight_kg} onChange={set("current_weight_kg")} /></Field>
        <Field label="Target weight"><Input inputMode="decimal" type="number" step="0.1" suffix="kg" value={f.target_weight_kg} onChange={set("target_weight_kg")} /></Field>
        <Field label="Goal"><Select value={f.goal} onChange={set("goal")}>{Object.entries(GOAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Activity level"><Select value={f.activity_level} onChange={set("activity_level")}>{Object.entries(ACTIVITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Measurement units" hint="Nutrition is always stored in grams internally."><Select value={f.unit_system} onChange={set("unit_system")}><option value="metric">Metric (g, kg, cm)</option><option value="imperial">Imperial labels</option></Select></Field>
        <Field label="Time zone" hint="Decides when “today” starts."><Input value={f.timezone} onChange={set("timezone")} /></Field>
        {p.estimates && (
          <div className="sm:col-span-2 rounded-[var(--radius-md)] bg-surface-2 px-4 py-3 text-[13px] text-ink-2 num">
            Estimated BMR <span className="text-ink">{kcal(p.estimates.bmr)} kcal</span> · maintenance (TDEE) <span className="text-ink">{kcal(p.estimates.tdee)} kcal</span>
          </div>
        )}
        <div className="sm:col-span-2 flex justify-end"><Button variant="primary" loading={save.isPending} onClick={submit}>Save profile</Button></div>
      </div>
    </Section>
  );
}

type Suggest = Record<"default" | "gym" | "rest", { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number }>;

function TargetsSection() {
  const targets = useTargets();
  const qc = useQueryClient();
  const suggest = useQuery({ queryKey: ["suggest"], queryFn: () => api<Suggest>("/targets/suggest"), retry: false });
  const [d, setD] = useState<Record<"default" | "gym" | "rest", TargetDraft> | null>(null);
  const [split, setSplit] = useState(false);
  useEffect(() => {
    if (targets.data && !d) {
      const c = targets.data.current;
      setD({ default: draftFrom(c.default), gym: draftFrom(c.gym ?? c.default), rest: draftFrom(c.rest ?? c.default) });
      setSplit(!!(c.gym || c.rest));
    }
  }, [targets.data, d]);
  const save = useMutation({
    mutationFn: async () => {
      const body = [{ day_type: "default", ...draftJson(d!.default) }];
      if (split) body.push({ day_type: "gym", ...draftJson(d!.gym) }, { day_type: "rest", ...draftJson(d!.rest) });
      await api("/targets", { method: "POST", json: body });
      if (!split) {
        if (targets.data?.current.gym) await api("/targets/day-type/gym", { method: "DELETE" });
        if (targets.data?.current.rest) await api("/targets/day-type/rest", { method: "DELETE" });
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.targets }); qc.invalidateQueries({ queryKey: ["day"] }); toast.success("Targets saved from today", { description: "Previous days keep the targets that applied to them." }); },
    onError: (e) => toast.error(errorText(e)),
  });
  if (!d) return <Section id="targets" title="Targets"><div className="skeleton h-40" /></Section>;
  const valid = draftValid(d.default) && (!split || (draftValid(d.gym) && draftValid(d.rest)));
  const s = suggest.data;
  return (
    <Section id="targets" title="Daily targets" desc="Changes apply from today. Each change is stored as a new version, so your history always reflects the targets you had at the time.">
      <div className="card p-5 md:p-6 flex flex-col gap-6">
        <label className="flex items-center gap-2.5 text-[14px] cursor-pointer">
          <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Different targets on gym and rest days
        </label>
        <TargetsRow label={split ? "Default (fallback)" : "Every day"} value={d.default} onChange={(v) => setD({ ...d, default: v })} suggestion={s?.default} onUseSuggestion={() => s && setD({ ...d, default: draftFrom(s.default) })} />
        {split && <TargetsRow label="Gym days" value={d.gym} onChange={(v) => setD({ ...d, gym: v })} suggestion={s?.gym} onUseSuggestion={() => s && setD({ ...d, gym: draftFrom(s.gym) })} />}
        {split && <TargetsRow label="Rest days" value={d.rest} onChange={(v) => setD({ ...d, rest: v })} suggestion={s?.rest} onUseSuggestion={() => s && setD({ ...d, rest: draftFrom(s.rest) })} />}
        {suggest.isError && <p className="text-[12px] text-ink-3">Complete your profile (sex, birth date, height, weight) to see calculated suggestions.</p>}
        <div className="flex justify-end"><Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save targets</Button></div>
      </div>
      {targets.data && targets.data.history.length > 0 && (
        <details className="mt-3 group">
          <summary className="text-[13px] text-ink-2 hover:text-ink list-none inline-flex items-center gap-1.5">Target history <span className="text-ink-3 group-open:rotate-90 transition-transform">›</span></summary>
          <ul className="card mt-2 divide-y divide-line text-[13px]">
            {targets.data.history.map((t) => (
              <li key={t.id} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
                <span className="w-24 text-ink-2">From {shortDate(t.effective_from)}</span>
                <Mark>{t.day_type}</Mark>
                <span className="num text-ink-2">{kcal(t.kcal)} kcal · <MacroName k="protein_g" /> {Math.round(t.protein_g)} g · <MacroName k="carbs_g" /> {Math.round(t.carbs_g)} g · <MacroName k="fat_g" /> {Math.round(t.fat_g)} g · <MacroName k="fiber_g" /> {Math.round(t.fiber_g)} g</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function ScheduleSection() {
  const schedule = useSchedule();
  const qc = useQueryClient();
  const [rows, setRows] = useState<{ weekday: number; day_type: "gym" | "rest"; workout_time: string; workout_label: string }[]>([]);
  useEffect(() => { if (schedule.data) setRows(schedule.data.map((r) => ({ ...r, workout_time: r.workout_time ?? "", workout_label: r.workout_label ?? "" }))); }, [schedule.data]);
  const save = useMutation({
    mutationFn: () => api("/schedule", { method: "PUT", json: rows.map((r) => ({ ...r, workout_time: r.workout_time || null, workout_label: r.workout_label || null })) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.schedule }); qc.invalidateQueries({ queryKey: ["day"] }); toast.success("Schedule saved"); },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Section id="schedule" title="Training schedule" desc="Decides which targets apply each day. You can override a single day from Today.">
      <div className="card divide-y divide-line">
        {rows.map((r, i) => (
          <div key={r.weekday} className="grid grid-cols-[100px_auto] sm:grid-cols-[120px_auto_120px_minmax(0,1fr)] gap-3 items-center px-4 py-2.5">
            <span className="text-[14px]">{WEEKDAYS[r.weekday]}</span>
            <Segmented size="sm" value={r.day_type} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, day_type: v } : x)))} options={[{ value: "gym", label: "Gym" }, { value: "rest", label: "Rest" }]} />
            <Input aria-label="Workout time" type="time" className="!h-8 hidden sm:block num" disabled={r.day_type === "rest"} value={r.workout_time} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, workout_time: e.target.value } : x)))} />
            <Input aria-label="Workout" className="!h-8 hidden sm:block" placeholder={r.day_type === "gym" ? "e.g. Push day" : ""} disabled={r.day_type === "rest"} value={r.workout_label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, workout_label: e.target.value } : x)))} />
          </div>
        ))}
      </div>
      <div className="flex justify-end mt-3"><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save schedule</Button></div>
    </Section>
  );
}

function CategoriesSection() {
  const meal = useMealCategories();
  const food = useFoodCategories();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [newMeal, setNewMeal] = useState({ name: "", time: "" });
  const [newFood, setNewFood] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string; time: string } | null>(null);
  const inv = () => { qc.invalidateQueries({ queryKey: qk.mealCats }); qc.invalidateQueries({ queryKey: qk.foodCats }); };
  const run = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: inv, onError: (e) => toast.error(errorText(e)) });
  return (
    <Section id="categories" title="Categories" desc="Meal categories organise your journal and plans. Food categories organise your library.">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="card p-4">
          <h3 className="text-[13px] font-semibold text-ink-2 mb-2">Meal categories</h3>
          <ul className="divide-y divide-line">
            {meal.data?.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2 min-h-11">
                {editing?.id === c.id ? (
                  <>
                    <Input className="!h-8" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                    <Input className="!h-8 !w-28 num" type="time" value={editing.time} onChange={(e) => setEditing({ ...editing, time: e.target.value })} />
                    <Button size="icon-sm" variant="primary" aria-label="Save" onClick={() => { run.mutate(() => api(`/meal-categories/${c.id}`, { method: "PATCH", json: { name: editing.name, default_time: editing.time || null } })); setEditing(null); }}><Check size={14} weight="bold" /></Button>
                  </>
                ) : (
                  <>
                    <span className="text-[14px] flex-1">{c.name}</span>
                    <span className="num text-[12px] text-ink-3">{c.default_time}</span>
                    <Button size="icon-sm" variant="ghost" aria-label={`Rename ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name, time: c.default_time ?? "" })}><PencilSimple size={14} /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Archive ${c.name}`} onClick={async () => (await confirm({ title: `Archive “${c.name}”?`, body: "Existing journal entries keep this category.", confirmLabel: "Archive" })) && run.mutate(() => api(`/meal-categories/${c.id}`, { method: "DELETE" }))}><Trash size={14} /></Button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-2 mt-3">
            <Input className="!h-9" placeholder="e.g. Pre-workout" value={newMeal.name} onChange={(e) => setNewMeal({ ...newMeal, name: e.target.value })} />
            <Input className="!h-9 !w-28 num" type="time" value={newMeal.time} onChange={(e) => setNewMeal({ ...newMeal, time: e.target.value })} />
            <Button size="icon" variant="secondary" aria-label="Add meal category" disabled={!newMeal.name.trim()} onClick={() => { run.mutate(() => api("/meal-categories", { method: "POST", json: { name: newMeal.name, default_time: newMeal.time || null } })); setNewMeal({ name: "", time: "" }); }}><Plus size={15} weight="bold" /></Button>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="text-[13px] font-semibold text-ink-2 mb-2">Your food categories</h3>
          <ul className="divide-y divide-line">
            {food.data?.filter((c) => !c.is_system).map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2 min-h-11">
                <span className="text-[14px] flex-1">{c.name}</span>
                <span className="num text-[12px] text-ink-3">{c.food_count}</span>
                <Button size="icon-sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={async () => (await confirm({ title: `Delete “${c.name}”?`, body: "Foods in it become uncategorised. Nothing else changes.", confirmLabel: "Delete", danger: true })) && run.mutate(() => api(`/food-categories/${c.id}`, { method: "DELETE" }))}><Trash size={14} /></Button>
              </li>
            ))}
            {!food.data?.some((c) => !c.is_system) && <li className="py-2 text-[13px] text-ink-3">{food.data?.length ?? 0} built-in categories. Add your own below.</li>}
          </ul>
          <div className="flex gap-2 mt-3">
            <Input className="!h-9" placeholder="e.g. Supplements" value={newFood} onChange={(e) => setNewFood(e.target.value)} />
            <Button size="icon" variant="secondary" aria-label="Add food category" disabled={!newFood.trim()} onClick={() => { run.mutate(() => api("/food-categories", { method: "POST", json: { name: newFood } })); setNewFood(""); }}><Plus size={15} weight="bold" /></Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

function AppearanceSection() {
  const profile = useProfile();
  const save = useSaveProfile();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const prefs: ThemePrefs = profile.data?.theme_prefs ?? {};
  const update = (p: ThemePrefs) => {
    const next = { ...prefs, ...p };
    qc.setQueryData<Profile>(qk.profile, (x) => (x ? { ...x, theme_prefs: next } : x));
    if (p.mode) switchTheme(next, reduce); else applyTheme(next);
    save.mutate({ theme_prefs: next });
  };
  return (
    <Section id="appearance" title="Appearance" desc="The visual identity is yours to configure. Choices sync to your account.">
      <div className="card p-5 md:p-6 flex flex-col gap-6">
        <Field label="Theme">
          <Segmented value={prefs.mode ?? "system"} onChange={(v) => update({ mode: v })} options={[
            { value: "system", label: <><Monitor size={14} />System</> }, { value: "light", label: <><Sun size={14} />Light</> }, { value: "dark", label: <><Moon size={14} />Dark</> },
          ]} />
        </Field>
        <Field label="Accent colour">
          <div className="flex gap-2 flex-wrap">
            {ACCENTS.map((a) => {
              const on = (prefs.accent ?? "leaf") === a.id;
              return (
                <button key={a.id} onClick={() => update({ accent: a.id })} aria-pressed={on}
                  className={cn("pressable flex items-center gap-2 h-10 pl-2 pr-3.5 rounded-[var(--radius-md)] border text-[13px]", on ? "border-ink shadow-[0_0_0_1px_var(--ink)]" : "border-line-strong hover:bg-surface-2")}>
                  <span className="size-6 rounded-[7px] grid place-items-center" style={{ background: a.swatch }}>{on && <Check size={13} weight="bold" color="white" />}</span>
                  {a.label}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Density" hint="Compact fits more rows on screen.">
          <Segmented value={prefs.density ?? "comfortable"} onChange={(v) => update({ density: v })} options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]} />
        </Field>
      </div>
    </Section>
  );
}

function DataSection() {
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const exp = async (kind: "json" | "zip") => {
    setBusy(kind);
    try { await download(`/data/export.${kind}`, `nutriloop-${new Date().toISOString().slice(0, 10)}.${kind}`); }
    catch (e) { toast.error(errorText(e)); }
    setBusy(null);
  };
  const imp = useMutation({
    mutationFn: (f: File) => { const fd = new FormData(); fd.append("file", f); return api<{ foods: number; weights: number; logs: number; skipped: number }>("/data/import", { method: "POST", body: fd }); },
    onSuccess: (r) => { qc.invalidateQueries(); toast.success(`Imported ${r.foods} foods, ${r.weights} weigh-ins, ${r.logs} journal entries`, { description: r.skipped ? `${r.skipped} duplicates skipped` : undefined }); },
    onError: (e) => toast.error(errorText(e)),
  });
  const reset = useMutation({
    mutationFn: () => api("/data/reset", { method: "POST", json: { confirm: "RESET", keep_profile: true } }),
    onSuccess: () => { qc.invalidateQueries(); toast.success("Your data was reset"); router.push("/today"); },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Section id="data" title="Data & account" desc="Everything lives in your own database. Export any time — JSON for a complete backup, CSV for spreadsheets.">
      <div className="card divide-y divide-line">
        <Row title="Export everything (JSON)" desc="Profile, targets, foods, recipes, plans, journal and weights."><Button variant="secondary" loading={busy === "json"} onClick={() => exp("json")}><DownloadSimple size={15} />Export</Button></Row>
        <Row title="Export spreadsheets (CSV)" desc="Journal, daily totals, weights and custom foods in a .zip."><Button variant="secondary" loading={busy === "zip"} onClick={() => exp("zip")}><DownloadSimple size={15} />Export</Button></Row>
        <Row title="Import a NutriLoop backup" desc="Adds custom foods, weigh-ins and journal entries from a JSON export. Never deletes anything.">
          <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) imp.mutate(f); e.target.value = ""; }} />
          <Button variant="secondary" loading={imp.isPending} onClick={() => file.current?.click()}><UploadSimple size={15} />Import</Button>
        </Row>
        <Row title="Sign out" desc="You can sign back in at any time."><Button variant="secondary" onClick={() => { tokens.clear(); qc.clear(); router.replace("/login"); }}><SignOut size={15} />Sign out</Button></Row>
        <Row title="Reset all data" desc="Deletes your journal, plans, recipes, custom foods, weights and targets. Your account and profile stay. This cannot be undone." danger>
          <Button variant="danger" loading={reset.isPending} onClick={async () => (await confirm({ title: "Reset all data?", body: "Export a backup first if you might want it back. This permanently deletes your NutriLoop data.", confirmLabel: "Reset everything", danger: true, requireText: "RESET" })) && reset.mutate()}>Reset</Button>
        </Row>
      </div>
    </Section>
  );
}

function Row({ title, desc, children, danger }: { title: string; desc: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <div className="flex items-center gap-4 px-4 md:px-5 py-4">
      <div className="flex-1 min-w-0">
        <div className={cn("text-[14px] font-medium", danger && "text-danger")}>{title}</div>
        <div className="text-[12px] text-ink-3 mt-0.5 leading-relaxed">{desc}</div>
      </div>
      {children}
    </div>
  );
}
