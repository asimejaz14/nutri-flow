"use client";

import { useMutation } from "@tanstack/react-query";
import { CalendarPlus, ChevronDown, History, Plus, RotateCcw, Scale, UtensilsCrossed } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FoodPicker } from "@/components/food/food-picker";
import { MacroLine } from "@/components/food/macro-line";
import { useLogSheet } from "@/components/log/log-provider";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { fmt, timeLabel } from "@/lib/format";
import { spring, stagger } from "@/lib/motion";
import { useDay, useMealCategories, useRefreshNutrition, useSavedMeals } from "@/lib/queries";
import type { DayMeal, DayOverview, FoodLog, PlanItem } from "@/lib/types";
import { BudgetPanel } from "./budget-panel";
import { DayHeader } from "./day-header";
import { ItemSheet } from "./item-sheet";
import { LogBlock, MealBlock, TimelineRow } from "./meal-block";
import { SuggestionsSheet } from "./suggestions-sheet";
import { useDayAction } from "./use-day-actions";
import { WeightSheet } from "./weight-sheet";

type Entry = { kind: "meal"; meal: DayMeal; log?: FoodLog; t: string } | { kind: "log"; log: FoodLog; t: string };

function buildTimeline(day: DayOverview): Entry[] {
  const byMeal = new Map<number, FoodLog>();
  for (const l of day.logs) if (l.day_meal_id) byMeal.set(l.day_meal_id, l);
  const used = new Set<number>();
  const entries: Entry[] = day.plan.meals.map((m) => {
    const log = (m.log_id && day.logs.find((l) => l.id === m.log_id)) || (m.day_meal_id ? byMeal.get(m.day_meal_id) : undefined);
    if (log) used.add(log.id);
    return { kind: "meal", meal: m, log, t: log?.logged_time ?? m.time_of_day ?? "99" };
  });
  for (const l of day.logs) if (!used.has(l.id)) entries.push({ kind: "log", log: l, t: l.logged_time ?? "99" });
  // Stable chronological order; untimed entries keep plan order at the end.
  return entries.map((e, i) => ({ e, i })).sort((a, b) => a.e.t.localeCompare(b.e.t) || a.i - b.i).map((x) => x.e);
}

export function DayView({ date }: { date: string }) {
  const { data: day, isPending, error } = useDay(date);
  const action = useDayAction(date);
  const refresh = useRefreshNutrition();
  const confirm = useConfirm();
  const { openLog } = useLogSheet();
  const [itemSel, setItemSel] = useState<{ meal: DayMeal; item: PlanItem } | null>(null);
  const [mealAction, setMealAction] = useState<{ kind: "add" | "replace" | "swap"; meal: DayMeal } | null>(null);
  const [saveFrom, setSaveFrom] = useState<FoodLog | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  const [busyMeal, setBusyMeal] = useState<string | null>(null);

  const timeline = useMemo(() => (day ? buildTimeline(day) : []), [day]);
  const cats = useMealCategories();
  const logLabel = (l: FoodLog) => l.meal_label || cats.data?.find((c) => c.id === l.meal_category_id)?.name || "Snack";

  const run = (args: Parameters<typeof action.mutate>[0], success?: string, after?: () => void) =>
    action.mutate(args, {
      onSuccess: () => {
        if (success) toast.success(success);
        after?.();
      },
      onError: (e) => toast.error(errorMessage(e)),
    });

  const deleteLog = useMutation({
    mutationFn: (id: number) => api.del(`/logs/${id}`),
    onSuccess: () => {
      refresh(date);
      toast("Entry removed");
    },
  });
  const deleteLogItem = useMutation({
    mutationFn: (v: { log: number; item: number }) => api.del(`/logs/${v.log}/items/${v.item}`),
    onSuccess: () => refresh(date),
  });

  if (error) return <div className="p-8 text-sm text-over">{errorMessage(error)}</div>;
  if (isPending || !day) return <DaySkeleton />;

  const planned = day.plan.meals.filter((m) => m.status === "planned");
  const hasPlan = day.plan.meals.length > 0;

  return (
    <div className="mx-auto max-w-[1180px] px-4 pb-10 pt-5 sm:px-6 lg:px-10 lg:pt-9">
      <DayHeader day={day} />

      <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="lg:hidden">
          <BudgetPanel day={day} onAdjust={() => setAdjustOpen(true)} compact />
        </div>

        <section aria-label="Meals and entries" className="min-w-0">
          {hasPlan || day.logs.length ? (
            <motion.ol variants={stagger(0.05)} initial="hidden" animate="show" className="relative">
              <span aria-hidden className="absolute bottom-6 left-[calc(3.25rem+0.75rem-3px)] top-5 w-px bg-line sm:left-[calc(4rem+0.75rem-3px)]" />
              {timeline.map((e) =>
                e.kind === "meal" ? (
                  <MealBlock
                    key={e.meal.ref}
                    meal={e.meal}
                    log={e.log}
                    otherMeals={planned.filter((m) => m.ref !== e.meal.ref)}
                    busy={busyMeal === e.meal.ref && action.isPending}
                    onLog={() => {
                      setBusyMeal(e.meal.ref);
                      run({ path: `/meals/${e.meal.ref}/log`, body: {} }, `${e.meal.name} logged`);
                    }}
                    onItem={(item) => setItemSel({ meal: e.meal, item })}
                    onAction={async (a) => {
                      if (a === "skip") run({ path: `/meals/${e.meal.ref}/status`, body: { status: "skipped" } }, `${e.meal.name} skipped`);
                      else if (a === "unskip") run({ path: `/meals/${e.meal.ref}/status`, body: { status: "planned" } });
                      else if (a === "save") setSaveFrom(e.log ?? null);
                      else setMealAction({ kind: a, meal: e.meal });
                    }}
                    onDeleteLog={async () => {
                      if (!e.log) return;
                      const ok = await confirm({ title: `Undo logging ${e.meal.name}?`, message: "The journal entry is deleted and the meal goes back to planned.", confirmLabel: "Undo log", destructive: true });
                      if (ok) deleteLog.mutate(e.log.id);
                    }}
                  />
                ) : (
                  <LogBlock
                    key={`log-${e.log.id}`}
                    log={e.log}
                    label={logLabel(e.log)}
                    onSave={() => setSaveFrom(e.log)}
                    onDeleteItem={(id) => deleteLogItem.mutate({ log: e.log.id, item: id })}
                    onDelete={async () => {
                      const ok = await confirm({ title: "Delete this entry?", message: `${e.log.items.length} item${e.log.items.length === 1 ? "" : "s"}, ${fmt(e.log.totals.energy_kcal)} kcal.`, confirmLabel: "Delete", destructive: true });
                      if (ok) deleteLog.mutate(e.log.id);
                    }}
                  />
                ),
              )}
              <TimelineRow time={null} muted>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="sm" variant="quiet" icon={<Plus className="size-4" />} onClick={() => openLog({ date })}>
                    Log something else
                  </Button>
                  <Button size="sm" variant="ghost" icon={<Scale className="size-4" />} onClick={() => setWeightOpen(true)}>
                    Record weight
                  </Button>
                </div>
              </TimelineRow>
            </motion.ol>
          ) : (
            <EmptyState
              icon={<UtensilsCrossed />}
              title="Nothing planned for this day"
              action={
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openLog({ date })}>
                    Log food
                  </Button>
                  <Link href="/plans">
                    <Button variant="secondary" icon={<CalendarPlus className="size-4" />}>
                      Set up a plan
                    </Button>
                  </Link>
                </div>
              }
            >
              Log what you eat as you go, or create a diet plan so your meals are waiting here each day.
            </EmptyState>
          )}

          {day.plan.changes.length ? <ChangeLog day={day} onReset={async () => {
            const ok = await confirm({ title: "Reset today's plan?", message: "Every change you made to today's meals is undone. Foods you've already logged stay in your journal.", confirmLabel: "Reset plan", destructive: true });
            if (ok) run({ path: "/reset" }, "Today's plan is back to the original");
          }} /> : null}
        </section>

        <aside className="hidden lg:block">
          <div className="sticky top-8 space-y-4">
            <BudgetPanel day={day} onAdjust={() => setAdjustOpen(true)} />
            <DayStats day={day} />
          </div>
        </aside>
      </div>

      <ItemSheet
        item={itemSel?.item ?? null}
        meal={itemSel?.meal ?? null}
        busy={action.isPending}
        onClose={() => setItemSel(null)}
        onAdjust={(p) => run({ method: "patch", path: `/items/${itemSel!.item.ref}`, body: { quantity: p.quantity, unit: p.unit } }, "Amount updated", () => setItemSel(null))}
        onReplace={(food, p) => run({ method: "put", path: `/items/${itemSel!.item.ref}`, body: { food_id: food.id, ...p } }, `Swapped in ${food.name}`, () => setItemSel(null))}
        onRemove={() => run({ method: "del", path: `/items/${itemSel!.item.ref}` }, `${itemSel!.item.name} removed for today`, () => setItemSel(null))}
        onRestore={() => run({ path: `/items/${itemSel!.item.ref}/restore` }, "Restored", () => setItemSel(null))}
      />

      <MealActionSheet
        state={mealAction}
        meals={planned}
        busy={action.isPending}
        onClose={() => setMealAction(null)}
        onAddFood={(food, p) => run({ path: `/meals/${mealAction!.meal.ref}/items`, body: { food_id: food.id, ...p } }, `${food.name} added to ${mealAction!.meal.name}`)}
        onReplace={(id) => run({ path: `/meals/${mealAction!.meal.ref}/replace`, body: { saved_meal_id: id } }, "Meal replaced for today", () => setMealAction(null))}
        onSwap={(ref) => run({ path: "/swap", body: { meal_a: mealAction!.meal.ref, meal_b: ref } }, "Meals swapped", () => setMealAction(null))}
      />

      <SaveMealSheet log={saveFrom} onClose={() => setSaveFrom(null)} />

      <SuggestionsSheet
        date={date}
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        busy={action.isPending}
        onApply={(adjustments) => run({ path: "/suggestions/apply", body: { adjustments } }, "Today's plan adjusted", () => setAdjustOpen(false))}
      />
      <WeightSheet open={weightOpen} onOpenChange={setWeightOpen} date={date} />
    </div>
  );
}

function DayStats({ day }: { day: DayOverview }) {
  const c = day.counts;
  return (
    <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-block border border-line bg-line text-center">
      {[
        { k: "Meals eaten", v: `${c.completed_meals}/${c.planned_meals}` },
        { k: "Unplanned", v: c.unplanned_entries },
        { k: "Changed", v: c.modified_meals },
      ].map((s) => (
        <div key={s.k} className="bg-surface px-2 py-3">
          <dd className="tnum text-base font-bold">{s.v}</dd>
          <dt className="text-2xs text-muted">{s.k}</dt>
        </div>
      ))}
    </dl>
  );
}

function ChangeLog({ day, onReset }: { day: DayOverview; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6 rounded-block border border-line">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold">
        <History className="size-4 text-muted" />
        Today&apos;s changes
        <span className="tnum rounded-full bg-ink/[0.06] px-1.5 text-2xs">{day.plan.changes.length}</span>
        <ChevronDown className={`ml-auto size-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={spring} className="overflow-hidden">
            <ul className="space-y-2 border-t border-line px-4 py-3">
              {day.plan.changes.map((c) => (
                <li key={c.id} className="flex gap-3 text-xs">
                  <span className="tnum w-12 shrink-0 text-faint">{timeLabel(new Date(c.created_at).toTimeString().slice(0, 5))}</span>
                  <span className="text-ink-2">{c.summary}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-line px-4 py-3">
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={onReset}>
                Reset to original plan
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function MealActionSheet({
  state,
  meals,
  busy,
  onClose,
  onAddFood,
  onReplace,
  onSwap,
}: {
  state: { kind: "add" | "replace" | "swap"; meal: DayMeal } | null;
  meals: DayMeal[];
  busy: boolean;
  onClose: () => void;
  onAddFood: Parameters<typeof FoodPicker>[0]["onPick"];
  onReplace: (savedMealId: number) => void;
  onSwap: (ref: string) => void;
}) {
  const saved = useSavedMeals();
  const title = !state ? "" : state.kind === "add" ? `Add to ${state.meal.name}` : state.kind === "replace" ? `Replace ${state.meal.name}` : `Swap ${state.meal.name} with…`;
  return (
    <Sheet open={!!state} onOpenChange={(o) => !o && onClose()} title={title} description="Applies to this day only." size="md">
      {state?.kind === "add" ? <FoodPicker autoFocus actionLabel="Add" onPick={onAddFood} /> : null}
      {state?.kind === "replace" ? (
        saved.data?.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
            {saved.data.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{m.name}</p>
                  <p className="truncate text-xs text-muted">{m.items.map((i) => i.name).join(", ")}</p>
                  <MacroLine n={m.totals} size="2xs" />
                </div>
                <Button size="sm" variant="secondary" loading={busy} onClick={() => onReplace(m.id)}>
                  Use
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">You don&apos;t have saved meals yet. Create them under Recipes &amp; meals, or save one from any journal entry.</p>
        )
      ) : null}
      {state?.kind === "swap" ? (
        <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
          {meals
            .filter((m) => m.ref !== state.meal.ref)
            .map((m) => (
              <li key={m.ref} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {m.name} {m.time_of_day ? <span className="font-normal text-muted">· {timeLabel(m.time_of_day)}</span> : null}
                  </p>
                  <p className="truncate text-xs text-muted">{m.items.filter((i) => !i.deleted).map((i) => i.name).join(", ") || "Empty"}</p>
                </div>
                <Button size="sm" variant="secondary" loading={busy} onClick={() => onSwap(m.ref)}>
                  Swap
                </Button>
              </li>
            ))}
        </ul>
      ) : null}
    </Sheet>
  );
}

function SaveMealSheet({ log, onClose }: { log: FoodLog | null; onClose: () => void }) {
  const [name, setName] = useState("");
  const save = useMutation({
    mutationFn: () => api.post("/saved-meals/from-log", { log_id: log!.id, name: name.trim() || log!.meal_label || "Saved meal" }),
    onSuccess: () => {
      toast.success("Saved. Find it under Saved in the log sheet.");
      onClose();
      setName("");
    },
  });
  return (
    <Sheet
      open={!!log}
      onOpenChange={(o) => !o && onClose()}
      title="Save as a meal"
      description="Log this combination again in one tap."
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Save meal
          </Button>
        </div>
      }
    >
      <Field label="Name">
        <Input autoFocus value={name} placeholder={log?.meal_label ?? "e.g. Usual breakfast"} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save.mutate()} />
      </Field>
      {log ? <p className="mt-3 text-xs text-muted">{log.items.map((i) => i.name).join(", ")}</p> : null}
    </Sheet>
  );
}

function DaySkeleton() {
  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-5 sm:px-6 lg:px-10 lg:pt-9" aria-busy>
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-2 h-9 w-56" />
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="ml-16 h-32" />
          ))}
        </div>
        <Skeleton className="hidden h-80 lg:block" />
      </div>
    </div>
  );
}
