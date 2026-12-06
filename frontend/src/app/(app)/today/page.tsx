"use client";
import { ArrowRight, CalendarPlus, ChatText, CookingPot, Fire, ForkKnife, Plus, Scales } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { Page } from "@/components/app/shell";
import { useQuickLog } from "@/components/app/quick-log-context";
import { WeightSheet } from "@/components/app/weight-sheet";
import { TargetsSheet } from "@/components/app/targets-sheet";
import { WeekStrip } from "@/components/charts/week-strip";
import { DayHero, MacroTiles } from "@/components/day/budget";
import { DayNav } from "@/components/day/day-nav";
import { LogList } from "@/components/day/log-list";
import { MealTimeline } from "@/components/day/meal-timeline";
import { SuggestionsPanel } from "@/components/day/suggestions";
import { Button } from "@/components/ui/button";
import { EmptyState, SectionTitle, Skeleton } from "@/components/ui/misc";
import { addDays, longDate } from "@/lib/dates";
import { useDay, useHousehold, useProfile, useSummary } from "@/lib/queries";
import { CookingSheet } from "@/components/day/cooking-sheet";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Late night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function TodayPage() {
  const profile = useProfile();
  const today = profile.data!.today;
  const [date, setDate] = useState(today);
  const day = useDay(date);
  const summary = useSummary(addDays(today, -13), today);
  const ql = useQuickLog();
  const [weight, setWeight] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [cookOpen, setCookOpen] = useState(false);
  const household = useHousehold();
  const isPast = date < today;
  const name = profile.data?.display_name?.split(" ")[0];

  return (
    <>
      <Page className="pt-4 md:pt-6">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div>
            <div className="label-caps">{date === today ? longDate(date) : "Viewing"}</div>
            {date !== today && <div className="display text-[26px] tracking-[-0.03em] mt-1">{longDate(date)}</div>}
          </div>
          <DayNav date={date} today={today} onChange={setDate} />
        </div>

        {!day.data ? (
          <div className="grid gap-4 lg:grid-cols-12">
            <Skeleton className="h-[320px] lg:col-span-8 !rounded-[var(--radius-lg)]" />
            <Skeleton className="h-[320px] lg:col-span-4 !rounded-[var(--radius-lg)]" />
          </div>
        ) : (
          // Two independent columns: each stacks with its own rhythm, so a taller cell on one side never leaves a hole on the other.
          <div className="grid gap-4 lg:grid-cols-12 items-start">
            {/* Main column — hero, macros, meals */}
            <div className="lg:col-span-8 flex flex-col gap-4 min-w-0">
              <DayHero day={day.data} onEditTargets={() => setTargetsOpen(true)} greeting={date === today ? <>{greeting()}{name ? `, ${name}` : ""}</> : undefined} />
              <MacroTiles day={day.data} />
            <section aria-label="Planned meals" className="min-w-0 mt-6">
              <SectionTitle action={
                <div className="flex items-center gap-3">
                  {(household.data?.some((m) => m.is_active) ?? false) && day.data.meals.length > 0 && (
                    <Button size="sm" variant="secondary" onClick={() => setCookOpen(true)}><CookingPot size={14} weight="bold" />How much to cook</Button>
                  )}
                  {day.data.plan && (
                    <Link href={`/plans/${day.data.plan.id}`} className="group hidden sm:inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-2 hover:text-ink">
                      {day.data.plan.name}<ArrowRight size={13} weight="bold" className="transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  )}
                </div>
              }>
                Today&apos;s meals <span className="text-ink-3 font-light num">{day.data.counts.eaten}/{day.data.counts.planned}</span>
              </SectionTitle>
              {day.data.meals.length ? (
                <MealTimeline day={day.data} editable={!isPast} />
              ) : (
                <div className="card px-6">
                  <EmptyState icon={<CalendarPlus size={22} weight="duotone" />} title={isPast ? "No plan was set for this day" : "No meals planned for this day"}
                    body={isPast ? "Past days only show what you actually logged." : "Activate a diet plan to see your meals here, or just log what you eat — NutriLoop tracks either way."}
                    action={!isPast && <Link href="/plans"><Button size="sm" variant="primary">Set up a plan</Button></Link>} />
                </div>
              )}
            </section>
            </div>

            {/* Side column — streak, actions, adaptive, unplanned */}
            <div className="lg:col-span-4 flex flex-col gap-4 min-w-0">
              <StreakCard streak={summary.data?.streak ?? 0} today={today} days={summary.data?.days ?? []} selected={date} onSelect={setDate} />
              <QuickActions onLog={() => ql.open({ date })} onDescribe={() => ql.open({ date, mode: "describe" })} onWeight={() => setWeight(true)} />
              {!isPast && <SuggestionsPanel date={date} hasUpcoming={day.data.upcoming.kcal > 0} />}
              <section aria-label="Unplanned food" className="card p-5">
                <div className="flex items-center justify-between mb-1">
                  <h2 className="display text-[19px] font-medium tracking-[-0.025em]">Also eaten</h2>
                  <Button size="icon-sm" variant="subtle" aria-label="Log unplanned food" onClick={() => ql.open({ date })}><Plus size={15} weight="bold" /></Button>
                </div>
                <p className="text-[12.5px] text-ink-3 mb-1">Food that wasn&apos;t in your plan.</p>
                {day.data.counts.unplanned_logs ? (
                  <LogList logs={day.data.logs} date={date} showPlanned={false} />
                ) : (
                  <EmptyState className="!py-6" icon={<ForkKnife size={20} weight="duotone" />} title="Nothing unplanned yet"
                    body="Log it anyway — your remaining budget and suggestions update instantly." />
                )}
              </section>
              {day.data.has_estimates && (
                <p className="text-[12px] text-ink-3 leading-relaxed px-1">Includes estimated values — totals are approximate where marked “Est.”</p>
              )}
            </div>
          </div>
        )}
      </Page>
      <WeightSheet open={weight} onClose={() => setWeight(false)} date={date} />
      <CookingSheet date={date} open={cookOpen} onClose={() => setCookOpen(false)} />
      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} initialDayType={day.data?.day_type ?? "default"} />
    </>
  );
}

function StreakCard({ streak, today, days, selected, onSelect }: { streak: number; today: string; days: import("@/lib/types").DaySummary[]; selected: string; onSelect: (d: string) => void }) {
  return (
    <section aria-label="This week" className="card p-5 md:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="h-14 min-w-14 px-3 rounded-[18px] bg-accent text-accent-ink grid place-items-center">
            <span className="display text-[30px] font-medium leading-none tracking-[-0.04em]">{streak}</span>
          </span>
          <div className="leading-tight">
            <div className="label-caps !text-ink">Day streak</div>
            <div className="text-[12.5px] text-ink-3 mt-1">{streak ? "Days in a row with food logged" : "Log today to start a streak"}</div>
          </div>
        </div>
        <Fire size={22} weight="duotone" className={streak ? "text-accent-text" : "text-ink-4"} />
      </div>
      <div className="mt-5"><WeekStrip today={today} days={days} selected={selected} onSelect={onSelect} /></div>
      <p className="mt-4 text-[11.5px] text-ink-3 flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-accent" />On target</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full ring-2 ring-ink/80" />Logged</span>
      </p>
    </section>
  );
}

function QuickActions({ onLog, onDescribe, onWeight }: { onLog: () => void; onDescribe: () => void; onWeight: () => void }) {
  const items = [
    { label: "Log food", sub: "Search your library", icon: Plus, onClick: onLog, primary: true },
    { label: "Describe", sub: "“2 rotis and daal”", icon: ChatText, onClick: onDescribe },
    { label: "Weigh in", sub: "Record weight", icon: Scales, onClick: onWeight },
  ];
  return (
    <div className="grid grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2.5">
      {items.map((i) => (
        <button key={i.label} onClick={i.onClick}
          className={`pressable lift group text-left rounded-[var(--radius-lg)] p-4 flex flex-col gap-5 ${i.primary ? "bg-ink text-on-ink shadow-[var(--shadow-2)]" : "bg-surface shadow-[var(--shadow-1)] hover:bg-surface-2"}`}>
          <span className={`size-9 rounded-full grid place-items-center transition-transform duration-200 group-hover:scale-110 ${i.primary ? "bg-accent text-accent-ink" : "bg-surface-2"}`}>
            <i.icon size={17} weight="bold" />
          </span>
          <span>
            <span className="block text-[14px] font-bold">{i.label}</span>
            <span className={`block text-[11.5px] mt-0.5 ${i.primary ? "text-on-ink/55" : "text-ink-3"}`}>{i.sub}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
