"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, NotebookPen, Plus } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MacroLine } from "@/components/food/macro-line";
import { LogEditSheet } from "@/components/journal/log-edit-sheet";
import { useLogSheet } from "@/components/log/log-provider";
import { Button } from "@/components/ui/button";
import { ConfidenceMark, EmptyState, PageHeader } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { addDays, dayLabel, fmt, parseISODate, portionText, shortDate, timeLabel, todayISO } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import { sumNutrients } from "@/lib/portion";
import { useMealCategories } from "@/lib/queries";
import type { FoodLog } from "@/lib/types";

function weekStart(iso: string) {
  const d = parseISODate(iso);
  const wd = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(iso, -wd);
}

export default function JournalPage() {
  const [start, setStart] = useState(() => weekStart(todayISO()));
  const end = addDays(start, 6);
  const { openLog } = useLogSheet();
  const cats = useMealCategories();
  const [editing, setEditing] = useState<FoodLog | null>(null);
  const logs = useQuery({ queryKey: ["journal", start, end], queryFn: () => api.get<FoodLog[]>(`/logs?start=${start}&end=${end}`) });

  const days = useMemo(() => {
    const by = new Map<string, FoodLog[]>();
    for (const l of logs.data ?? []) by.set(l.log_date, [...(by.get(l.log_date) ?? []), l]);
    return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [logs.data]);

  const isThisWeek = start === weekStart(todayISO());
  const catName = (id: number | null) => cats.data?.find((c) => c.id === id)?.name;

  return (
    <div className="mx-auto max-w-[860px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader
        title="Journal"
        description="Everything you've eaten, with the nutrition it had when you logged it."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openLog()}>
            Log food
          </Button>
        }
      />
      <div className="mb-5 flex items-center gap-2">
        <Button size="sm" variant="secondary" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))} className="!px-2">
          <ChevronLeft className="size-4" />
        </Button>
        <span className="tnum min-w-0 text-sm font-semibold">
          {shortDate(start)} – {shortDate(end)}
        </span>
        <Button size="sm" variant="secondary" aria-label="Next week" disabled={isThisWeek} onClick={() => setStart(addDays(start, 7))} className="!px-2">
          <ChevronRight className="size-4" />
        </Button>
        {!isThisWeek ? (
          <Button size="sm" variant="ghost" onClick={() => setStart(weekStart(todayISO()))}>
            This week
          </Button>
        ) : null}
      </div>

      {logs.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : days.length ? (
        <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="flex flex-col gap-8">
          {days.map(([date, entries]) => {
            const total = sumNutrients(entries.map((e) => e.totals));
            return (
              <motion.section key={date} variants={fadeUp} aria-labelledby={`d-${date}`}>
                <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 id={`d-${date}`} className="text-base font-bold">
                    <Link href={date === todayISO() ? "/" : `/day/${date}`} className="hover:underline hover:underline-offset-4">
                      {dayLabel(date)}
                    </Link>
                  </h2>
                  <MacroLine n={total} />
                </header>
                <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
                  {entries.map((l) => (
                    <li key={l.id}>
                      <button onClick={() => setEditing(l)} className="flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2">
                        <span className="tnum w-14 shrink-0 pt-px text-xs text-muted">{l.logged_time ? timeLabel(l.logged_time) : "—"}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                            {l.meal_label || catName(l.meal_category_id) || "Entry"}
                            {l.is_unplanned ? <span className="rounded-full bg-ink/[0.05] px-2 py-px text-2xs font-semibold text-muted">Unplanned</span> : <span className="rounded-full bg-accent-soft px-2 py-px text-2xs font-semibold text-accent">From plan</span>}
                            {l.has_estimates ? <ConfidenceMark confidence="estimate" /> : null}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted">{l.items.map((i) => `${i.name} (${portionText(Number(i.quantity), i.unit)})`).join(", ")}</span>
                          {l.note ? <span className="mt-1 block text-xs italic text-ink-2">{l.note}</span> : null}
                        </span>
                        <span className="tnum shrink-0 text-sm font-semibold">{fmt(l.totals.energy_kcal)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </motion.section>
            );
          })}
        </motion.div>
      ) : (
        <EmptyState icon={<NotebookPen />} title="Nothing logged this week" action={<Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => openLog()}>Log food</Button>}>
          Entries appear here as you log meals, snacks and estimates.
        </EmptyState>
      )}
      <LogEditSheet log={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
