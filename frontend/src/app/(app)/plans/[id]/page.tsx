"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, CheckCircle, Copy, ForkKnife, Plus, Trash, CopySimple } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { PlanBudget, PlanBudgetBar } from "@/components/app/plan-budget";
import { TargetsSheet } from "@/components/app/targets-sheet";
import { fromItem, ItemsEditor, itemsValid, toPayload, totalOf, type EditorItem } from "@/components/food/items-editor";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useConfirm } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { Mark, Skeleton } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/dates";
import { addN, emptyNutrients, kcal, MACROS } from "@/lib/format";
import { t } from "@/lib/motion";
import { errorText, qk, useHousehold, useMealCategories, usePlan, useSchedule, useTargets, useTemplates } from "@/lib/queries";
import type { HouseholdMember, Plan, TargetSet } from "@/lib/types";

type MealDraft = { key: string; id?: number; name: string; meal_category_id: number | null; scheduled_time: string; shared_with: number[] | null; items: EditorItem[] };
type DayDraft = { weekday: number | null; meals: MealDraft[] };
let seq = 0;
const nk = () => `m${++seq}`;
/** Meals before 04:00 belong to the end of the day (late-night snack after a midnight bedtime). */
const dayKey = (t: string) => (!t ? "99" : t < "04:00" ? `3${t}` : `1${t}`);

function toDraft(p: Plan): DayDraft[] {
  const days: DayDraft[] = p.days.map((d) => ({
    weekday: d.weekday,
    meals: d.meals.map((m) => ({ key: nk(), id: m.id, name: m.name, meal_category_id: m.meal_category_id, scheduled_time: m.scheduled_time ?? "", shared_with: m.shared_with ?? null, items: m.items.map(fromItem) })),
  }));
  if (p.kind === "daily" && !days.length) days.push({ weekday: null, meals: [] });
  if (p.kind === "weekly") for (let i = 0; i < 7; i++) if (!days.some((d) => d.weekday === i)) days.push({ weekday: i, meals: [] });
  return days.sort((a, b) => (a.weekday ?? -1) - (b.weekday ?? -1));
}

export default function PlanEditorPage() {
  const { id } = useParams<{ id: string }>();
  const plan = usePlan(Number(id));
  if (!plan.data) return <Page className="pt-10"><Skeleton className="h-96 rounded-[var(--radius-lg)]" /></Page>;
  return <PlanEditor key={`${plan.data.id}-${plan.data.updated_at}`} plan={plan.data} />;
}

function PlanEditor({ plan }: { plan: Plan }) {
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cats = useMealCategories();
  const targets = useTargets();
  const schedule = useSchedule();
  const templates = useTemplates();
  const household = useHousehold();
  const [name, setName] = useState(plan.name);
  const [kind, setKind] = useState(plan.kind);
  const [days, setDays] = useState<DayDraft[]>(() => toDraft(plan));
  const [wd, setWd] = useState<number | null>(plan.kind === "weekly" ? 0 : null);
  const [dirty, setDirty] = useState(false);
  const [tplPick, setTplPick] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const day = days.find((d) => d.weekday === wd) ?? days[0];
  const setDay = (fn: (d: DayDraft) => DayDraft) => { setDirty(true); setDays((ds) => ds.map((d) => (d.weekday === day.weekday ? fn(d) : d))); };
  const setMeal = (key: string, patch: Partial<MealDraft>) => setDay((d) => ({ ...d, meals: d.meals.map((m) => (m.key === key ? { ...m, ...patch } : m)) }));

  const dayTotals = useMemo(() => day.meals.reduce((acc, m) => addN(acc, totalOf(m.items)), emptyNutrients()), [day]);
  const dayType = wd === null ? "default" : schedule.data?.find((s) => s.weekday === wd)?.day_type;
  const tgt: TargetSet | null | undefined = (dayType && dayType !== "default" ? targets.data?.current[dayType as "gym" | "rest"] : null) ?? targets.data?.current.default;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim() || "Untitled plan", kind,
        days: days.filter((d) => (kind === "daily" ? d.weekday === null : d.weekday !== null)).map((d) => ({
          weekday: d.weekday,
          meals: [...d.meals].sort((a, b) => dayKey(a.scheduled_time).localeCompare(dayKey(b.scheduled_time))).map((m) => ({
            id: m.id, name: m.name.trim() || "Meal", meal_category_id: m.meal_category_id, scheduled_time: m.scheduled_time || null, shared_with: m.shared_with, items: toPayload(m.items),
          })),
        })),
      };
      return api<Plan>(`/plans/${plan.id}`, { method: "PUT", json: body });
    },
    onSuccess: (p) => { setDirty(false); qc.setQueryData(qk.plan(p.id), p); qc.invalidateQueries({ queryKey: qk.plans }); toast.success("Plan saved", { description: plan.is_active ? "Days already started keep their own copy; use “Reset day to plan” on Today to pull changes in." : undefined }); },
    onError: (e) => toast.error(errorText(e)),
  });
  const activate = useMutation({
    mutationFn: (reset: boolean) => api(`/plans/${plan.id}/${plan.is_active ? "deactivate" : "activate"}${!plan.is_active && reset ? "?reset_today=true" : ""}`, { method: "POST" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.plans }); qc.invalidateQueries({ queryKey: qk.plan(plan.id) }); qc.invalidateQueries({ queryKey: ["day"] }); toast.success(plan.is_active ? "Plan deactivated" : "Plan is now active"); },
  });
  const dup = useMutation({ mutationFn: () => api<Plan>(`/plans/${plan.id}/duplicate`, { method: "POST" }), onSuccess: (p) => { qc.invalidateQueries({ queryKey: qk.plans }); router.push(`/plans/${p.id}`); } });
  const archive = useMutation({ mutationFn: () => api(`/plans/${plan.id}/archive?archived=${!plan.is_archived}`, { method: "POST" }), onSuccess: () => { qc.invalidateQueries({ queryKey: qk.plans }); router.push("/plans"); } });
  const del = useMutation({ mutationFn: () => api(`/plans/${plan.id}`, { method: "DELETE" }), onSuccess: () => { qc.invalidateQueries({ queryKey: qk.plans }); router.push("/plans"); toast.success("Plan deleted"); } });

  const addMeal = (catId?: number) => {
    const c = cats.data?.find((x) => x.id === catId) ?? cats.data?.find((x) => !day.meals.some((m) => m.meal_category_id === x.id));
    setDay((d) => ({ ...d, meals: [...d.meals, { key: nk(), name: c?.name ?? "Meal", meal_category_id: c?.id ?? null, scheduled_time: c?.default_time ?? "", shared_with: null, items: [] }] }));
  };
  const addTemplate = async (tid: number) => {
    const tpl = templates.data?.find((x) => x.id === tid);
    if (!tpl) return;
    const c = cats.data?.find((x) => x.id === tpl.meal_category_id);
    setDay((d) => ({ ...d, meals: [...d.meals, { key: nk(), name: tpl.name, meal_category_id: tpl.meal_category_id, scheduled_time: c?.default_time ?? "", shared_with: null, items: tpl.items.map(fromItem) }] }));
    setTplPick(false);
  };
  const copyDayTo = (targetsWd: number[]) => {
    setDirty(true);
    setDays((ds) => ds.map((d) => (d.weekday !== null && targetsWd.includes(d.weekday)
      ? { ...d, meals: day.meals.map((m) => ({ ...m, key: nk(), id: undefined, items: m.items.map((i) => ({ ...i, key: nk() + i.key })) })) } : d)));
    toast.success(`Copied ${WEEKDAYS[day.weekday ?? 0]} to ${targetsWd.length} ${targetsWd.length === 1 ? "day" : "days"}`);
  };
  const switchKind = (k: "daily" | "weekly") => {
    if (k === kind) return;
    setDirty(true);
    setKind(k);
    if (k === "weekly") {
      const base = days.find((d) => d.weekday === null)?.meals ?? [];
      setDays([0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, meals: base.map((m) => ({ ...m, key: nk(), id: undefined })) })));
      setWd(0);
    } else {
      const base = days.find((d) => d.weekday === (wd ?? 0))?.meals ?? [];
      setDays([{ weekday: null, meals: base.map((m) => ({ ...m, key: nk(), id: undefined })) }]);
      setWd(null);
    }
  };
  const allValid = days.every((d) => d.meals.every((m) => itemsValid(m.items)));

  return (
    <>
      <PageHeader
        eyebrow={<Link href="/plans" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} />Plans</Link>}
        title={<input aria-label="Plan name" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} className="bg-transparent outline-none w-full max-w-[640px] rounded-[6px] hover:bg-surface-2 focus:bg-surface-2 -mx-1 px-1 cursor-text" />}
        actions={<>
          <Menu items={[
            { label: "Duplicate plan", icon: <Copy size={15} />, onSelect: () => dup.mutate() },
            { label: plan.is_archived ? "Unarchive" : "Archive", icon: <Archive size={15} />, onSelect: () => archive.mutate() },
            "divider",
            { label: "Delete plan", icon: <Trash size={15} />, danger: true, onSelect: async () => (await confirm({ title: "Delete this plan?", body: "Days already planned and your journal keep their own copies.", confirmLabel: "Delete", danger: true })) && del.mutate() },
          ]} trigger={({ toggle }) => <Button variant="ghost" onClick={toggle}>More</Button>} />
          <Button variant={plan.is_active ? "secondary" : "secondary"} loading={activate.isPending} onClick={async () => {
            if (plan.is_active) return activate.mutate(false);
            const reset = await confirm({ title: "Activate this plan?", body: "Upcoming days will follow this plan. Apply it to today as well? (Meals you've already eaten today are kept.)", confirmLabel: "Activate & apply to today" });
            activate.mutate(reset);
          }}>
            <CheckCircle size={15} weight={plan.is_active ? "fill" : "regular"} className={plan.is_active ? "text-accent" : ""} />{plan.is_active ? "Active" : "Activate"}
          </Button>
          <Button variant="primary" disabled={!dirty || !allValid} loading={save.isPending} onClick={() => save.mutate()}>{dirty ? "Save plan" : "Saved"}</Button>
        </>}
      >
        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <div className="inline-flex p-0.5 rounded-[var(--radius-md)] bg-surface-2 border border-line">
            {(["daily", "weekly"] as const).map((k) => (
              <button key={k} onClick={() => switchKind(k)} className={cn("pressable h-8 px-3 text-[13px] rounded-[7px] font-medium", kind === k ? "bg-surface shadow-[var(--shadow-1)] text-ink border border-line" : "text-ink-3")}>
                {k === "daily" ? "Same every day" : "Different per weekday"}
              </button>
            ))}
          </div>
          {plan.is_archived && <Mark tone="danger">Archived</Mark>}
        </div>
        {kind === "weekly" && (
          <div className="mt-5 flex gap-1 overflow-x-auto scrollbar-none -mx-5 px-5 md:mx-0 md:px-0" role="tablist">
            {WEEKDAYS_SHORT.map((d, i) => {
              const dd = days.find((x) => x.weekday === i);
              const k = dd ? dd.meals.reduce((s, m) => s + totalOf(m.items).kcal, 0) : 0;
              const type = schedule.data?.find((s) => s.weekday === i)?.day_type;
              return (
                <button key={d} role="tab" aria-selected={wd === i} onClick={() => setWd(i)}
                  className={cn("relative pressable flex flex-col items-start justify-center px-3 h-14 min-w-[84px] rounded-[var(--radius-md)] border text-left", wd === i ? "border-transparent" : "border-line hover:border-line-strong bg-surface")}>
                  {wd === i && <motion.span layoutId="wd-tab" transition={t.layout} className="absolute inset-0 rounded-[var(--radius-md)] bg-ink" />}
                  <span className={cn("relative text-[13px] font-medium", wd === i ? "text-on-ink" : "text-ink")}>{d} <span className={cn("text-[11px] font-normal", wd === i ? "text-on-ink/60" : "text-ink-3")}>{type === "gym" ? "· gym" : ""}</span></span>
                  <span className={cn("relative num text-[12px]", wd === i ? "text-on-ink/70" : "text-ink-3")}>{k ? `${kcal(k)} kcal` : "Empty"}</span>
                </button>
              );
            })}
          </div>
        )}
      </PageHeader>
      <Page>
        <PlanBudgetBar totals={dayTotals} target={tgt} onEditTargets={() => setTargetsOpen(true)} />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
          <div className="flex flex-col gap-4 min-w-0">
            <AnimatePresence initial={false} mode="popLayout">
              {day.meals.map((m) => {
                const mt = totalOf(m.items);
                return (
                  <motion.section layout key={m.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={t.base} className="card p-4 md:p-5">
                    <div className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_160px_120px_auto] gap-2 items-center mb-2">
                      <Input aria-label="Meal name" value={m.name} onChange={(e) => setMeal(m.key, { name: e.target.value })} className="!h-9 font-medium" />
                      <Select aria-label="Meal category" className="!h-9 hidden sm:block" value={m.meal_category_id ?? ""} onChange={(e) => setMeal(m.key, { meal_category_id: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">No category</option>
                        {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                      <Input aria-label="Time" type="time" className="!h-9 hidden sm:block num" value={m.scheduled_time} onChange={(e) => setMeal(m.key, { scheduled_time: e.target.value })} />
                      <Button size="icon-sm" variant="ghost" aria-label={`Remove ${m.name}`} onClick={() => setDay((d) => ({ ...d, meals: d.meals.filter((x) => x.key !== m.key) }))}><Trash size={15} /></Button>
                    </div>
                    {household.data?.some((x) => x.is_active) && (
                      <SharingRow meal={m} members={household.data.filter((x) => x.is_active)} onChange={(shared_with) => setMeal(m.key, { shared_with })} />
                    )}
                    <ItemsEditor items={m.items} onChange={(items) => setMeal(m.key, { items })} />
                    <div className="flex justify-end mt-2"><span className="num text-[13px] text-ink-2">{kcal(mt.kcal)} kcal</span></div>
                  </motion.section>
                );
              })}
            </AnimatePresence>
            {!day.meals.length && (
              <div className="card border-dashed px-5 py-10 text-center">
                <p className="text-[14px] text-ink-2">{kind === "weekly" ? `${WEEKDAYS[wd ?? 0]} has no meals yet.` : "This plan has no meals yet."}</p>
                <p className="text-[13px] text-ink-3 mt-1">Add meal slots, then fill them with foods, recipes or saved meals.</p>
              </div>
            )}
            <div className="flex gap-2 flex-wrap">
              <Button variant="secondary" onClick={() => addMeal()}><Plus size={14} weight="bold" />Add meal slot</Button>
              <Button variant="ghost" onClick={() => setTplPick(true)} disabled={!templates.data?.length}><ForkKnife size={14} />Add a saved meal</Button>
              {kind === "weekly" && day.meals.length > 0 && (
                <Menu align="start" items={[
                  { label: "Copy to all other days", icon: <CopySimple size={15} />, onSelect: () => copyDayTo([0, 1, 2, 3, 4, 5, 6].filter((x) => x !== wd)) },
                  { label: "Copy to weekdays (Mon–Fri)", icon: <CopySimple size={15} />, onSelect: () => copyDayTo([0, 1, 2, 3, 4].filter((x) => x !== wd)) },
                  { label: "Copy to all gym days", icon: <CopySimple size={15} />, onSelect: () => copyDayTo((schedule.data ?? []).filter((s) => s.day_type === "gym" && s.weekday !== wd).map((s) => s.weekday)) },
                  { label: "Copy to all rest days", icon: <CopySimple size={15} />, onSelect: () => copyDayTo((schedule.data ?? []).filter((s) => s.day_type === "rest" && s.weekday !== wd).map((s) => s.weekday)) },
                ]} trigger={({ toggle }) => <Button variant="ghost" onClick={toggle}><Copy size={14} />Copy this day…</Button>} />
              )}
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <PlanBudget totals={dayTotals} target={tgt} onEditTargets={() => setTargetsOpen(true)}
              label={`${kind === "weekly" ? WEEKDAYS[wd ?? 0] : "Daily budget"}${dayType && dayType !== "default" ? ` · ${dayType} day` : ""}`} />
            {dirty && <p className="text-[12px] text-ink-3 px-2">Unsaved changes — remember to save the plan.</p>}
          </div>
        </div>
      </Page>
      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)}
        initialDayType={dayType && dayType !== "default" && targets.data?.current[dayType as "gym" | "rest"] ? (dayType as "gym" | "rest") : "default"} />
      <Sheet open={tplPick} onClose={() => setTplPick(false)} title="Add a saved meal">
        <ul className="flex flex-col">
          {templates.data?.map((tp) => (
            <li key={tp.id}>
              <button onClick={() => addTemplate(tp.id)} className="pressable w-full flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-[var(--radius-md)] hover:bg-surface-2 text-left">
                <span className="min-w-0"><span className="block text-[14px]">{tp.name}</span><span className="block text-[12px] text-ink-3 truncate">{tp.items.map((i) => i.name).join(", ")}</span></span>
                <span className="num text-[14px]">{kcal(tp.totals.kcal)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/** Who shares this planned meal. Default follows each person's usual meals; chips override it for this slot. */
function SharingRow({ meal, members, onChange }: { meal: MealDraft; members: HouseholdMember[]; onChange: (ids: number[] | null) => void }) {
  const defaults = members.filter((m) => !m.meal_category_ids.length || (meal.meal_category_id != null && m.meal_category_ids.includes(meal.meal_category_id))).map((m) => m.id);
  const current = meal.shared_with ?? defaults;
  const factor = 1 + members.filter((m) => current.includes(m.id)).reduce((s, m) => s + m.portion_factor, 0);
  return (
    <div className="flex items-center gap-1.5 flex-wrap mb-2 px-1">
      <span className="text-[12px] font-bold text-ink-3 mr-1">Cooking for</span>
      <span className="h-7 px-3 rounded-full bg-ink text-on-ink text-[12px] font-bold inline-flex items-center">You</span>
      {members.map((m) => {
        const on = current.includes(m.id);
        return (
          <button key={m.id} type="button" aria-pressed={on} onClick={() => onChange(on ? current.filter((x) => x !== m.id) : [...current, m.id])}
            className={cn("pressable h-7 px-3 rounded-full text-[12px] font-bold", on ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-3 line-through decoration-ink-4 hover:bg-surface-3")}>
            {m.name}
          </button>
        );
      })}
      <span className="text-[11.5px] text-ink-3 num ml-1">cook ×{factor.toFixed(2).replace(/\.?0+$/, "")}</span>
      {meal.shared_with != null && <button type="button" onClick={() => onChange(null)} className="text-[11.5px] font-bold text-ink-3 hover:text-ink underline underline-offset-2 ml-1">reset</button>}
    </div>
  );
}
