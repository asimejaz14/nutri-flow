"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LineChart, Scale, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { WeightSheet } from "@/components/day/weight-sheet";
import { EnergyChart, StatTile, WeightChart } from "@/components/progress/charts";
import { useTheme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { EmptyState, PageHeader, SectionTitle } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt, KG_PER_LB, shortDate, todayISO } from "@/lib/format";
import type { Analytics, SummaryBlock } from "@/lib/types";

type Range = "7" | "30" | "90";

export default function ProgressPage() {
  const [range, setRange] = useState<Range>("30");
  const { prefs } = useTheme();
  const imperial = prefs.units === "imperial";
  const toDisplay = (kg: number) => (imperial ? kg / KG_PER_LB : kg);
  const unit = imperial ? "lb" : "kg";
  const router = useRouter();
  const [weightOpen, setWeightOpen] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ["progress", range], queryFn: () => api.get<Analytics>(`/progress?days=${range}`) });
  const delWeight = useMutation({ mutationFn: (id: number) => api.del(`/weights/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["progress"] }) });
  const a = q.data;

  return (
    <div className="mx-auto max-w-[1080px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader
        title="Progress"
        description="Trends over days and weeks matter more than any single day."
        actions={
          <>
            <Segmented<Range>
              size="sm"
              label="Range"
              value={range}
              onChange={setRange}
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "90", label: "90 days" },
              ]}
            />
            <Button size="sm" variant="secondary" icon={<Scale className="size-4" />} onClick={() => setWeightOpen(true)}>
              Record weight
            </Button>
          </>
        }
      />
      {q.isPending || !a ? (
        <div className="grid gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
          <Skeleton className="h-64 sm:col-span-4" />
        </div>
      ) : a.days_tracked === 0 && !a.weight.entries.length ? (
        <EmptyState icon={<LineChart />} title="Not enough data yet">
          Log food for a few days and record your weight now and then. Trends show up here as soon as there&apos;s something to compare.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-10">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Days tracked" value={`${a.days_tracked}`} unit={`of ${a.days_in_range}`} sub={a.streak ? `${a.streak}-day streak` : "Log today to start a streak"} />
            <StatTile
              label="Average energy"
              value={fmt(a.overall.avg.energy_kcal)}
              unit="kcal"
              sub={a.overall.avg_target.energy_kcal ? `Target averages ${fmt(a.overall.avg_target.energy_kcal)}` : undefined}
            />
            <StatTile label="Protein target met" value={a.overall.protein_adherence_pct == null ? "–" : `${fmt(a.overall.protein_adherence_pct)}%`} sub="Days at 90% of target or more" />
            <StatTile
              label="Weight change"
              value={a.weight.change_kg == null ? "–" : `${a.weight.change_kg > 0 ? "+" : ""}${fmt(toDisplay(a.weight.change_kg), 1)}`}
              unit={a.weight.change_kg == null ? undefined : unit}
              sub={a.weight.weekly_rate_kg != null ? `${a.weight.weekly_rate_kg > 0 ? "+" : ""}${fmt(toDisplay(a.weight.weekly_rate_kg), 2)} ${unit} a week (trend)` : "Needs two weigh-ins"}
            />
          </div>

          <section>
            <SectionTitle>Energy by day</SectionTitle>
            <p className="mb-3 mt-0.5 text-xs text-muted">Tap a day to see what was planned against what you ate.</p>
            <div className="rounded-panel border border-line bg-surface p-4 sm:p-5">
              <EnergyChart days={a.days} onPick={(d) => router.push(d === todayISO() ? "/" : `/day/${d}`)} />
            </div>
          </section>

          <section>
            <SectionTitle>Gym days vs rest days</SectionTitle>
            <p className="mb-3 mt-0.5 text-xs text-muted">Averages over tracked days in this range.</p>
            <div className="overflow-x-auto rounded-panel border border-line bg-surface">
              <table className="tnum w-full min-w-[34rem] text-sm">
                <thead className="text-xs text-muted">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2.5 text-left font-medium" />
                    <th className="px-3 py-2.5 text-right font-medium">Days</th>
                    <th className="px-3 py-2.5 text-right font-medium">Energy</th>
                    <th className="px-3 py-2.5 text-right font-medium text-protein">Protein</th>
                    <th className="px-3 py-2.5 text-right font-medium text-carbs">Carbs</th>
                    <th className="px-3 py-2.5 text-right font-medium text-fat">Fat</th>
                    <th className="px-4 py-2.5 text-right font-medium" title="Days within 10% of the energy target">Energy on target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  <CompareRow label="Gym days" b={a.gym} />
                  <CompareRow label="Rest days" b={a.rest} />
                  <CompareRow label="All days" b={a.overall} strong />
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <SectionTitle
              action={
                a.weight.entries.length ? (
                  <Button size="sm" variant="ghost" onClick={() => setShowTable(!showTable)}>
                    {showTable ? "Hide entries" : "Show entries"}
                  </Button>
                ) : undefined
              }
            >
              Weight
            </SectionTitle>
            <div className="mt-3 rounded-panel border border-line bg-surface p-4 sm:p-5">
              {a.weight.entries.length ? (
                <WeightChart entries={a.weight.entries.map((e) => ({ date: e.entry_date, weight_kg: e.weight_kg }))} trend={a.weight.trend} unit={unit} toDisplay={toDisplay} />
              ) : (
                <p className="text-sm text-muted">No weigh-ins in this range. Weigh yourself at the same time of day for the clearest trend.</p>
              )}
              {showTable ? (
                <table className="tnum mt-4 w-full border-t border-line text-sm">
                  <tbody className="divide-y divide-line">
                    {[...a.weight.entries].reverse().map((w) => (
                      <tr key={w.id}>
                        <td className="py-2">{shortDate(w.entry_date)}</td>
                        <td className="py-2 text-right font-semibold">
                          {fmt(toDisplay(w.weight_kg), 1)} {unit}
                        </td>
                        <td className="py-2 text-right text-muted">{w.body_fat_pct ? `${fmt(w.body_fat_pct, 1)}% fat` : ""}</td>
                        <td className="w-10 py-2 text-right">
                          <button
                            aria-label={`Delete weigh-in on ${shortDate(w.entry_date)}`}
                            onClick={async () => {
                              if (await confirm({ title: "Delete this weigh-in?", confirmLabel: "Delete", destructive: true })) delWeight.mutate(w.id);
                            }}
                            className="grid size-8 place-items-center rounded-full text-muted hover:bg-over-soft hover:text-over"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          </section>

          {a.weeks.length > 1 ? (
            <section>
              <SectionTitle>Week by week</SectionTitle>
              <div className="mt-3 overflow-x-auto rounded-panel border border-line bg-surface">
                <table className="tnum w-full min-w-[34rem] text-sm">
                  <thead className="text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2.5 text-left font-medium">Week of</th>
                      <th className="px-3 py-2.5 text-right font-medium">Days logged</th>
                      <th className="px-3 py-2.5 text-right font-medium">Avg energy</th>
                      <th className="px-3 py-2.5 text-right font-medium">Avg protein</th>
                      <th className="px-3 py-2.5 text-right font-medium">Plan meals eaten</th>
                      <th className="px-4 py-2.5 text-right font-medium">Unplanned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...a.weeks].reverse().map((w) => (
                      <tr key={w.week_start}>
                        <td className="px-4 py-2.5">{shortDate(w.week_start)}</td>
                        <td className="px-3 py-2.5 text-right">{w.days}</td>
                        <td className="px-3 py-2.5 text-right">{fmt(w.avg.energy_kcal)}</td>
                        <td className="px-3 py-2.5 text-right">{fmt(w.avg.protein_g)} g</td>
                        <td className="px-3 py-2.5 text-right">{w.plan_completion_pct == null ? "–" : `${fmt(w.plan_completion_pct)}%`}</td>
                        <td className="px-4 py-2.5 text-right">{w.unplanned_entries}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>
      )}
      <WeightSheet open={weightOpen} onOpenChange={setWeightOpen} date={todayISO()} />
    </div>
  );
}

function CompareRow({ label, b, strong }: { label: string; b: SummaryBlock; strong?: boolean }) {
  const cell = (k: string, unit = "") => {
    const v = b.avg[k];
    const t = b.avg_target[k];
    return (
      <td className="px-3 py-2.5 text-right">
        <span className={cn(strong && "font-semibold")}>{v == null ? "–" : `${fmt(v)}${unit}`}</span>
        {t ? <span className="block text-2xs text-muted">of {fmt(t)}{unit}</span> : null}
      </td>
    );
  };
  return (
    <tr className={cn(strong && "bg-surface-2")}>
      <th scope="row" className={cn("px-4 py-2.5 text-left", strong ? "font-bold" : "font-semibold")}>
        {label}
      </th>
      <td className="px-3 py-2.5 text-right">{b.days}</td>
      {cell("energy_kcal")}
      {cell("protein_g", " g")}
      {cell("carbs_g", " g")}
      {cell("fat_g", " g")}
      <td className="px-4 py-2.5 text-right">{b.energy_adherence_pct == null ? "–" : `${fmt(b.energy_adherence_pct)}%`}</td>
    </tr>
  );
}
