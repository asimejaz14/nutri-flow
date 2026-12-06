"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Barbell, ChartLineUp, Couch, Fire, Plus, Scales, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { WeightSheet } from "@/components/app/weight-sheet";
import { CalorieBars } from "@/components/charts/calorie-bars";
import { MacroBar } from "@/components/charts/macro-bar";
import { WeightChart } from "@/components/charts/weight-chart";
import { LogList } from "@/components/day/log-list";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { EmptyState, SectionTitle, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { addDays, longDate, shortDate } from "@/lib/dates";
import { grams, kcal, MACROS, signed } from "@/lib/format";
import { errorText, qk, useProfile, useSummary, useWeights } from "@/lib/queries";
import type { Averages, DayMeal, FoodLog, Nutrients } from "@/lib/types";

export default function ProgressPage() {
  const profile = useProfile();
  const today = profile.data!.today;
  const [range, setRange] = useState<"7" | "30" | "90">("30");
  const start = addDays(today, -(Number(range) - 1));
  const summary = useSummary(start, today);
  const weights = useWeights();
  const [weightOpen, setWeightOpen] = useState(false);
  const [inspect, setInspect] = useState<string | null>(null);
  const confirm = useConfirm();
  const qc = useQueryClient();
  const delW = useMutation({ mutationFn: (id: number) => api(`/weights/${id}`, { method: "DELETE" }), onSuccess: () => { qc.invalidateQueries({ queryKey: qk.weights }); toast.success("Entry deleted"); }, onError: (e) => toast.error(errorText(e)) });

  const w = weights.data?.entries ?? [];
  const latest = w[w.length - 1];
  const weekAgo = [...w].reverse().find((e) => e.date <= addDays(today, -7));
  const monthAgo = [...w].reverse().find((e) => e.date <= addDays(today, -30));
  const goal = weights.data?.target_weight_kg ?? null;
  const s = summary.data;

  return (
    <>
      <PageHeader eyebrow="Progress" title="How it's going" actions={<Button variant="primary" onClick={() => setWeightOpen(true)}><Plus size={15} weight="bold" />Record weight</Button>} />
      <Page className="flex flex-col gap-10">
        {/* Weight */}
        <section>
          <SectionTitle>Body weight</SectionTitle>
          {weights.isLoading ? <Skeleton className="h-72 rounded-[var(--radius-lg)]" /> : !w.length ? (
            <div className="card px-5"><EmptyState icon={<Scales size={20} />} title="No weigh-ins yet" body="Weigh in under similar conditions (e.g. mornings). NutriLoop shows a 7-day trend so day-to-day water swings don't mislead you."
              action={<Button size="sm" variant="primary" onClick={() => setWeightOpen(true)}>Record your weight</Button>} /></div>
          ) : (
            <div className="card p-5 md:p-6 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
              <dl className="grid grid-cols-2 lg:grid-cols-1 gap-4 content-start">
                <Stat label="Trend weight" value={`${latest.trend_kg.toFixed(1)} kg`} sub={`Last weigh-in ${latest.weight_kg.toFixed(1)} kg · ${shortDate(latest.date)}`} />
                <Stat label="7 days" value={weekAgo ? `${signed(latest.trend_kg - weekAgo.trend_kg, (n) => n.toFixed(1))} kg` : "—"} />
                <Stat label="30 days" value={monthAgo ? `${signed(latest.trend_kg - monthAgo.trend_kg, (n) => n.toFixed(1))} kg` : "—"} />
                {goal && <Stat label="To target" value={`${Math.abs(latest.trend_kg - goal).toFixed(1)} kg`} sub={`Target ${goal} kg`} />}
              </dl>
              <div className="min-w-0">
                <WeightChart entries={w} target={goal} />
              </div>
            </div>
          )}
          {w.length > 0 && (
            <details className="mt-3 group">
              <summary className="text-[13px] text-ink-2 hover:text-ink list-none inline-flex items-center gap-1.5">All entries & measurements <span className="text-ink-3 group-open:rotate-90 transition-transform">›</span></summary>
              <div className="card mt-3 overflow-x-auto">
                <table className="w-full text-[13px] min-w-[640px]">
                  <thead><tr className="label-caps text-left">{["Date", "Weight", "Trend", "Body fat", "Waist", "Chest", "Hips", "Arm", "Thigh", "Note", ""].map((h) => <th key={h} className="px-4 h-10 font-medium border-b border-line">{h}</th>)}</tr></thead>
                  <tbody>
                    {[...w].reverse().map((e) => (
                      <tr key={e.id} className="hover:bg-surface-2/60 border-b border-line last:border-0">
                        <td className="px-4 py-2.5">{shortDate(e.date)}</td>
                        <td className="px-4 num">{e.weight_kg.toFixed(1)}</td>
                        <td className="px-4 num text-ink-3">{e.trend_kg.toFixed(1)}</td>
                        {(["body_fat_pct", "waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm"] as const).map((k) => <td key={k} className="px-4 num text-ink-2">{e[k] ?? "—"}</td>)}
                        <td className="px-4 text-ink-3 max-w-[200px] truncate">{e.note}</td>
                        <td className="px-2"><Button size="icon-sm" variant="ghost" aria-label="Delete entry" onClick={async () => (await confirm({ title: "Delete this weigh-in?", confirmLabel: "Delete", danger: true })) && delW.mutate(e.id)}><Trash size={14} /></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>

        {/* Nutrition */}
        <section>
          <SectionTitle action={<Segmented size="sm" value={range} onChange={setRange} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />}>Nutrition history</SectionTitle>
          {!s ? <Skeleton className="h-72 rounded-[var(--radius-lg)]" /> : !s.logged_days ? (
            <div className="card px-5"><EmptyState icon={<ChartLineUp size={20} />} title="No logged days in this range" body="Once you log food, daily intake vs target, consistency and gym/rest comparisons appear here." /></div>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Tile label="Avg energy" value={kcal(s.average?.kcal)} unit="kcal" sub={s.average?.target ? `target ${kcal(s.average.target.kcal)}` : undefined} />
                <Tile label="Avg protein" value={grams(s.average?.protein_g, 0)} unit="g" sub={s.average?.target ? `target ${grams(s.average.target.protein_g, 0)} g` : undefined} />
                <Tile label="On target" value={s.average?.adherence_pct != null ? `${Math.round(s.average.adherence_pct)}` : "—"} unit="%" sub="±10% energy, ≥90% protein" />
                <Tile label="Logging" value={`${s.logged_days}/${s.total_days}`} unit="days" sub={s.streak ? <span className="inline-flex items-center gap-1"><Fire size={12} weight="fill" className="text-fat" />{s.streak}-day streak</span> : undefined} />
              </div>
              <div className="card p-5 md:p-6">
                <div className="flex items-baseline justify-between mb-5">
                  <h3 className="display text-[19px] font-medium tracking-[-0.025em]">Daily energy vs target</h3>
                  <span className="text-[12px] text-ink-3">Select a day to inspect it</span>
                </div>
                <CalorieBars days={s.days} start={s.start} end={s.end} today={today} onSelect={setInspect} />
              </div>
              <div className="grid gap-5 md:grid-cols-2">
                <DayTypeCard title="Gym days" icon={<Barbell size={16} />} a={s.by_day_type.gym} />
                <DayTypeCard title="Rest days" icon={<Couch size={16} />} a={s.by_day_type.rest} />
              </div>
              {s.weeks.length > 1 && (
                <div className="card overflow-x-auto">
                  <table className="w-full text-[13px] min-w-[560px]">
                    <thead><tr className="label-caps text-left">{["Week of", "Days", "Avg kcal", "Protein", "Carbs", "Fat", "On target"].map((h) => <th key={h} className="px-4 h-10 font-medium border-b border-line">{h}</th>)}</tr></thead>
                    <tbody>
                      {[...s.weeks].reverse().map((wk) => (
                        <tr key={wk.week_start} className="border-b border-line last:border-0 hover:bg-surface-2/60">
                          <td className="px-4 py-2.5">{shortDate(wk.week_start)}</td>
                          <td className="px-4 num">{wk.days}</td>
                          <td className="px-4 num">{kcal(wk.kcal)}</td>
                          <td className="px-4 num">{grams(wk.protein_g, 0)}</td>
                          <td className="px-4 num">{grams(wk.carbs_g, 0)}</td>
                          <td className="px-4 num">{grams(wk.fat_g, 0)}</td>
                          <td className="px-4 num">{wk.adherence_pct != null ? `${Math.round(wk.adherence_pct)}%` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      </Page>
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} date={today} />
      <DayInspector date={inspect} onClose={() => setInspect(null)} />
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="display text-[30px] font-light tracking-[-0.04em] leading-tight">{value}</dd>
      {sub && <dd className="text-[11px] text-ink-3">{sub}</dd>}
    </div>
  );
}

function Tile({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: React.ReactNode }) {
  return (
    <div className="card p-5">
      <div className="text-[12.5px] font-bold text-ink-3">{label}</div>
      <div className="mt-3"><span className="display text-[40px] font-extralight leading-none tracking-[-0.05em]">{value}</span><span className="text-[12px] font-bold text-ink-3 ml-1.5">{unit}</span></div>
      {sub && <div className="text-[11px] text-ink-3 mt-0.5">{sub}</div>}
    </div>
  );
}

function DayTypeCard({ title, icon, a }: { title: string; icon: React.ReactNode; a: Averages }) {
  return (
    <div className="card p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="display text-[19px] font-medium tracking-[-0.025em] inline-flex items-center gap-2">{icon}{title}</h3>
        {a && <span className="text-[12px] text-ink-3 num">{a.days} days · {a.adherence_pct != null ? `${Math.round(a.adherence_pct)}% on target` : ""}</span>}
      </div>
      {!a ? <p className="text-[13px] text-ink-3">No logged {title.toLowerCase()} in this range.</p> : (
        <>
          <div><span className="display text-[40px] font-extralight leading-none tracking-[-0.05em]">{kcal(a.kcal)}</span><span className="text-[12px] text-ink-3 ml-1">kcal avg{a.target ? ` / ${kcal(a.target.kcal)}` : ""}</span></div>
          {MACROS.slice(0, 3).map((m) => <MacroBar key={m.key} compact label={m.label} color={m.color} consumed={a[m.key]} target={a.target?.[m.key]} />)}
        </>
      )}
    </div>
  );
}

type DayDetail = { date: string; original_plan: Nutrients; modified_plan: Nutrients; actual: Nutrients; meals: DayMeal[]; logs: FoodLog[]; snapshot: { day_type: string; target: Nutrients | null } };

function DayInspector({ date, onClose }: { date: string | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ["day-detail", date], queryFn: () => api<DayDetail>(`/analytics/day/${date}`), enabled: !!date });
  const d = q.data;
  const cols: { k: keyof Nutrients; l: string; f: (n: number) => string }[] = [
    { k: "kcal", l: "Energy", f: kcal }, { k: "protein_g", l: "Protein", f: (n) => `${grams(n, 0)} g` }, { k: "carbs_g", l: "Carbs", f: (n) => `${grams(n, 0)} g` }, { k: "fat_g", l: "Fat", f: (n) => `${grams(n, 0)} g` },
  ];
  return (
    <Sheet open={!!date} onClose={onClose} width={600} title={date ? longDate(date) : ""} description={d ? `${d.snapshot.day_type === "gym" ? "Gym" : "Rest"} day · planned vs actual` : undefined}>
      {!d ? <Skeleton className="h-60" /> : (
        <div className="flex flex-col gap-6">
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-ink-3"><th className="font-normal py-2 px-1" />{cols.map((c) => <th key={c.k} className="font-normal py-2 px-1 text-right">{c.l}</th>)}</tr></thead>
              <tbody>
                {([["Target", d.snapshot.target], ["Original plan", d.original_plan], ["Plan after changes", d.modified_plan], ["Actually eaten", d.actual]] as const).map(([l, n]) => (
                  <tr key={l} className={l === "Actually eaten" ? "font-medium border-t border-line" : ""}>
                    <td className="py-2 px-1 text-ink-2">{l}</td>
                    {cols.map((c) => <td key={c.k} className="py-2 px-1 text-right num">{n ? c.f(n[c.k] as number) : "—"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="text-[13px] font-semibold text-ink-2 mb-1">Journal</h3>
            {d.logs.length ? <LogList logs={d.logs} date={d.date} /> : <p className="text-[13px] text-ink-3 py-2">Nothing logged.</p>}
          </div>
        </div>
      )}
    </Sheet>
  );
}
