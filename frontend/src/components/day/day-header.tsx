"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Dumbbell, Moon } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { addDays, dayLabel, longDate, todayISO } from "@/lib/format";
import { spring } from "@/lib/motion";
import { qk } from "@/lib/queries";
import type { DayOverview } from "@/lib/types";

const hrefFor = (d: string) => (d === todayISO() ? "/" : `/day/${d}`);

export function DayHeader({ day }: { day: DayOverview }) {
  const qc = useQueryClient();
  const setType = useMutation({
    mutationFn: (t: "gym" | "rest") => api.put(`/day-type/${day.date}?day_type=${t}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.day(day.date) });
      qc.invalidateQueries({ queryKey: ["day", day.date, "suggestions"] });
    },
  });
  const isToday = day.date === todayISO();
  const label = dayLabel(day.date);

  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1 text-xs text-muted">
          <Link href={hrefFor(addDays(day.date, -1))} aria-label="Previous day" className="-ml-1.5 grid size-7 place-items-center rounded-full hover:bg-ink/[0.06] hover:text-ink">
            <ChevronLeft className="size-4" />
          </Link>
          <span className="tnum font-medium">{longDate(day.date)}</span>
          <Link href={hrefFor(addDays(day.date, 1))} aria-label="Next day" className="grid size-7 place-items-center rounded-full hover:bg-ink/[0.06] hover:text-ink">
            <ChevronRight className="size-4" />
          </Link>
          {!isToday ? (
            <Link href="/" className="ml-1 rounded-full px-2 py-0.5 font-semibold text-accent hover:bg-accent-soft">
              Back to today
            </Link>
          ) : null}
        </div>
        <h1 className="mt-0.5 text-xl font-extrabold tracking-[-0.025em] sm:text-2xl">{label}</h1>
        {day.plan.plan_name ? (
          <p className="mt-1 text-xs text-muted">
            {day.plan.plan_name}
            {day.plan.plan_day_name && day.plan.plan_day_name !== day.plan.plan_name ? ` · ${day.plan.plan_day_name}` : ""}
            {day.plan.source === "modified" ? " · adjusted for today" : ""}
          </p>
        ) : null}
      </div>
      <div role="radiogroup" aria-label="Day type" className="relative inline-flex rounded-full border border-line bg-surface p-[3px]">
        {(["gym", "rest"] as const).map((t) => {
          const active = day.day_type === t;
          const Icon = t === "gym" ? Dumbbell : Moon;
          return (
            <button
              key={t}
              role="radio"
              aria-checked={active}
              onClick={() => !active && setType.mutate(t)}
              className={cn("relative flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors", active ? "text-accent-ink" : "text-muted hover:text-ink")}
            >
              {active ? <motion.span layoutId="daytype" transition={spring} className="absolute inset-0 rounded-full bg-accent" /> : null}
              <Icon className="relative size-3.5" />
              <span className="relative">{t === "gym" ? "Gym day" : "Rest day"}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
}
