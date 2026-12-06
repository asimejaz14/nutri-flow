"use client";
import { BookOpenText, Plus } from "@phosphor-icons/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { Page, PageHeader } from "@/components/app/shell";
import { useQuickLog } from "@/components/app/quick-log-context";
import { DayNav } from "@/components/day/day-nav";
import { LogList } from "@/components/day/log-list";
import { MacroBar } from "@/components/charts/macro-bar";
import { Button } from "@/components/ui/button";
import { EmptyState, Mark, Skeleton } from "@/components/ui/misc";
import { longDate } from "@/lib/dates";
import { kcal, MACROS } from "@/lib/format";
import { useDay, useMealCategories, useProfile } from "@/lib/queries";
import type { FoodLog } from "@/lib/types";

function Journal() {
  const profile = useProfile();
  const today = profile.data!.today;
  const params = useSearchParams();
  const router = useRouter();
  const date = params.get("date") ?? today;
  const setDate = (d: string) => router.replace(`/journal?date=${d}`);
  const day = useDay(date);
  const cats = useMealCategories();
  const ql = useQuickLog();

  const groups = useMemo(() => {
    const logs = day.data?.logs ?? [];
    const by = new Map<string, FoodLog[]>();
    for (const l of logs) {
      const k = l.meal_category ?? "Other";
      by.set(k, [...(by.get(k) ?? []), l]);
    }
    const order = (cats.data ?? []).map((c) => c.name);
    return [...by.entries()].sort((a, b) => (order.indexOf(a[0]) + 99) % 99 - (order.indexOf(b[0]) + 99) % 99);
  }, [day.data?.logs, cats.data]);

  return (
    <>
      <PageHeader eyebrow="Food journal" title={longDate(date)} actions={
        <>
          <DayNav date={date} today={today} onChange={setDate} />
          <Button variant="primary" onClick={() => ql.open({ date })}><Plus size={15} weight="bold" />Log food</Button>
        </>
      } />
      <Page>
        {!day.data ? <Skeleton className="h-64 rounded-[var(--radius-lg)]" /> : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
            <div className="min-w-0 flex flex-col gap-6">
              {groups.length === 0 && (
                <div className="card px-5">
                  <EmptyState icon={<BookOpenText size={20} />} title="Nothing logged on this day"
                    body="Everything you eat — planned or not — lives here, in order. Only journal entries count towards your totals."
                    action={<Button size="sm" variant="primary" onClick={() => ql.open({ date })}>Log food</Button>} />
                </div>
              )}
              {groups.map(([name, logs]) => (
                <section key={name}>
                  <div className="flex items-baseline justify-between mb-2">
                    <h2 className="display text-[19px] font-medium tracking-[-0.025em]">{name}</h2>
                    <span className="num text-[12px] text-ink-3">{kcal(logs.reduce((s, l) => s + l.totals.kcal, 0))} kcal</span>
                  </div>
                  <div className="card px-5"><LogList logs={logs} date={date} /></div>
                </section>
              ))}
            </div>
            <aside className="card p-6 flex flex-col gap-4 lg:sticky lg:top-24">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] text-ink-2">Day total</span>
                {day.data.has_estimates && <Mark tone="warn">Includes estimates</Mark>}
              </div>
              <div>
                <span className="display text-[56px] font-extralight leading-none tracking-[-0.055em]">{kcal(day.data.consumed.kcal)}</span>
                <span className="text-[13px] text-ink-3 ml-1.5">{day.data.targets ? `of ${kcal(day.data.targets.kcal)} kcal` : "kcal"}</span>
              </div>
              {MACROS.map((m) => <MacroBar key={m.key} compact label={m.label} color={m.color} consumed={day.data!.consumed[m.key]} target={day.data!.targets?.[m.key]} />)}
              <p className="text-[12px] text-ink-3 border-t border-line pt-3">
                {day.data.logs.length} {day.data.logs.length === 1 ? "entry" : "entries"} · {day.data.counts.unplanned_logs} unplanned · {day.data.day_type === "gym" ? "gym day" : "rest day"}
              </p>
            </aside>
          </div>
        )}
      </Page>
    </>
  );
}

export default function JournalPage() {
  return <Suspense><Journal /></Suspense>;
}
