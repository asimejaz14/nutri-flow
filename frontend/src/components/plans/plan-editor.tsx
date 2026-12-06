"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowUp, BookmarkCheck, CheckCircle2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BudgetBar } from "@/components/budget/budget-bar";
import { ItemSheet } from "@/components/day/item-sheet";
import { FoodPicker } from "@/components/food/food-picker";
import { MacroLine } from "@/components/food/macro-line";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input, Select } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ConfidenceMark } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt, NUTRIENTS, portionText, WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/format";
import { spring } from "@/lib/motion";
import { qk, useMealCategories, usePlan, useSavedMeals } from "@/lib/queries";
import type { Plan, PlanDay, PlanItem, PlanMeal } from "@/lib/types";

type Method = "post" | "put" | "patch" | "del";

function usePlanAction(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method = "post", path, body }: { method?: Method; path: string; body?: unknown }) =>
      method === "del" ? api.del<Plan>(path) : api[method]<Plan>(path, body),
    onSuccess: (plan) => {
      if (plan && typeof plan === "object" && "days" in plan) qc.setQueryData(qk.plan(id), plan);
      else qc.invalidateQueries({ queryKey: qk.plan(id) });
      qc.invalidateQueries({ queryKey: qk.plans });
      qc.invalidateQueries({ queryKey: ["day"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function PlanEditor({ id }: { id: number }) {
  const { data: plan, isPending, error } = usePlan(id);
  const act = usePlanAction(id);
  const confirm = useConfirm();
  const [dayId, setDayId] = useState<number | null>(null);
  const [itemSel, setItemSel] = useState<{ meal: PlanMeal; item: PlanItem } | null>(null);
  const [adding, setAdding] = useState<{ meal: PlanMeal; kind: "food" | "saved" | "swap" } | null>(null);
  const [editingMeal, setEditingMeal] = useState<PlanMeal | null>(null);
  const [newMeal, setNewMeal] = useState(false);
  const [newDay, setNewDay] = useState(false);
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    if (plan && (dayId === null || !plan.days.some((d) => d.id === dayId))) setDayId(plan.days[0]?.id ?? null);
  }, [plan, dayId]);

  if (error) return <div className="p-8 text-sm text-over">{errorMessage(error)}</div>;
  if (isPending || !plan)
    return (
      <div className="mx-auto max-w-[1100px] px-4 pt-8 sm:px-6 lg:px-10">
        <Skeleton className="h-8 w-60" />
        <Skeleton className="mt-6 h-64" />
      </div>
    );

  const day = plan.days.find((d) => d.id === dayId) ?? plan.days[0];

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-12 pt-5 sm:px-6 lg:px-10 lg:pt-9">
      <Link href="/plans" className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> All plans
      </Link>
      <header className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">{plan.name}</h1>
          <button onClick={() => setRenaming(true)} aria-label="Rename plan" className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06] hover:text-ink">
            <Pencil className="size-4" />
          </button>
        </div>
        {plan.is_active ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
            <CheckCircle2 className="size-3.5" /> Active plan
          </span>
        ) : (
          <Button size="sm" variant="secondary" icon={<CheckCircle2 className="size-4" />} onClick={() => act.mutate({ path: `/plans/${id}/activate` })}>
            Make active
          </Button>
        )}
      </header>

      {/* Day tabs */}
      <div className="scrollbar-none -mx-4 mt-6 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="tablist" aria-label="Plan days">
        {plan.days.map((d) => {
          const active = d.id === day?.id;
          return (
            <button
              key={d.id}
              role="tab"
              aria-selected={active}
              onClick={() => setDayId(d.id)}
              className={cn("relative shrink-0 rounded-ctl px-3.5 py-2 text-left transition-colors", active ? "text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink")}
            >
              {active ? <motion.span layoutId="plan-day" transition={spring} className="absolute inset-0 rounded-ctl border border-line bg-surface shadow-raise" /> : null}
              <span className="relative block text-sm font-semibold">{d.name}</span>
              <span className="tnum relative block text-2xs text-muted">{fmt(d.totals.energy_kcal)} kcal</span>
            </button>
          );
        })}
        <button onClick={() => setNewDay(true)} className="flex shrink-0 items-center gap-1.5 rounded-ctl px-3 text-sm font-semibold text-accent hover:bg-accent-soft">
          <Plus className="size-4" /> Day
        </button>
      </div>

      {day ? (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-label={`${day.name} meals`} className="min-w-0">
            <DaySettings day={day} plan={plan} act={act} canDelete={plan.days.length > 1} />
            <ul className="mt-5 flex flex-col gap-3">
              <AnimatePresence initial={false}>
                {day.meals.map((m, i) => (
                  <motion.li key={m.id} layout transition={spring} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                    <PlanMealCard
                      meal={m}
                      first={i === 0}
                      last={i === day.meals.length - 1}
                      canSwap={day.meals.length > 1}
                      onItem={(item) => setItemSel({ meal: m, item })}
                      onAdd={(kind) => setAdding({ meal: m, kind })}
                      onEdit={() => setEditingMeal(m)}
                      onMove={(dir) => {
                        const ids = day.meals.map((x) => x.id);
                        const j = i + dir;
                        [ids[i], ids[j]] = [ids[j], ids[i]];
                        act.mutate({ method: "put", path: `/plan-days/${day.id}/meal-order`, body: ids });
                      }}
                      onDelete={async () => {
                        const ok = await confirm({ title: `Remove ${m.name}?`, message: "Removed from this plan day. Days you've already logged keep their history.", confirmLabel: "Remove", destructive: true });
                        if (ok) act.mutate({ method: "del", path: `/planned-meals/${m.id}` });
                      }}
                    />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            <Button variant="quiet" className="mt-3" icon={<Plus className="size-4" />} onClick={() => setNewMeal(true)}>
              Add a meal
            </Button>
          </section>
          <aside>
            <div className="sticky top-8 rounded-panel border border-line bg-surface p-5">
              <h2 className="text-sm font-bold">Day total vs target</h2>
              <p className="mt-0.5 text-xs text-muted">{day.day_type === "any" ? "Compared with your default target." : `Compared with your ${day.day_type} day target.`}</p>
              <div className="mt-4 space-y-4">
                {NUTRIENTS.map((n, i) => (
                  <BudgetBar
                    key={n.key}
                    nutrientKey={n.key}
                    label={n.label}
                    unit={n.unit}
                    color={n.color}
                    consumed={0}
                    planned={day.totals[n.key]}
                    target={day.target ? (day.target as Record<string, number>)[n.key] : null}
                    size={i === 0 ? "lg" : "md"}
                    delay={i * 0.04}
                    variant="plan"
                  />
                ))}
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      <ItemSheet
        item={itemSel?.item ?? null}
        meal={itemSel?.meal ?? null}
        busy={act.isPending}
        scopeNote="changes the plan from today onward"
        onClose={() => setItemSel(null)}
        onAdjust={(p) =>
          act.mutate(
            { method: "put", path: `/planned-meal-items/${itemSel!.item.id}`, body: { food_id: itemSel!.item.food_id, recipe_id: itemSel!.item.recipe_id, ...p } },
            { onSuccess: () => setItemSel(null) },
          )
        }
        onReplace={(food, p) => act.mutate({ method: "put", path: `/planned-meal-items/${itemSel!.item.id}`, body: { food_id: food.id, ...p } }, { onSuccess: () => { setItemSel(null); toast.success(`Swapped in ${food.name}`); } })}
        onRemove={() => act.mutate({ method: "del", path: `/planned-meal-items/${itemSel!.item.id}` }, { onSuccess: () => setItemSel(null) })}
        onRestore={() => setItemSel(null)}
      />

      <Sheet
        open={!!adding}
        onOpenChange={(o) => !o && setAdding(null)}
        title={adding?.kind === "food" ? `Add to ${adding.meal.name}` : adding?.kind === "saved" ? `Load a saved meal into ${adding?.meal.name}` : `Swap ${adding?.meal.name} with…`}
        size="md"
      >
        {adding?.kind === "food" ? (
          <FoodPicker
            autoFocus
            onPick={(food, p) => act.mutate({ path: `/planned-meals/${adding.meal.id}/items`, body: { food_id: food.id, ...p } }, { onSuccess: () => toast.success(`${food.name} added`) })}
          />
        ) : null}
        {adding?.kind === "saved" ? <LoadSaved onPick={(sid, replace) => act.mutate({ path: `/planned-meals/${adding.meal.id}/load-saved-meal`, body: { saved_meal_id: sid, replace } }, { onSuccess: () => setAdding(null) })} /> : null}
        {adding?.kind === "swap" && day ? (
          <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
            {day.meals
              .filter((m) => m.id !== adding.meal.id)
              .map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{m.name}</p>
                    <p className="truncate text-xs text-muted">{m.items.map((i) => i.name).join(", ") || "Empty"}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => act.mutate({ path: `/planned-meals/${adding.meal.id}/swap/${m.id}` }, { onSuccess: () => setAdding(null) })}>
                    Swap
                  </Button>
                </li>
              ))}
          </ul>
        ) : null}
      </Sheet>

      <MealFormSheet
        open={newMeal || !!editingMeal}
        meal={editingMeal}
        onClose={() => {
          setNewMeal(false);
          setEditingMeal(null);
        }}
        onSave={(v) =>
          act.mutate(
            editingMeal ? { method: "patch", path: `/planned-meals/${editingMeal.id}`, body: v } : { path: `/plan-days/${day!.id}/meals`, body: v },
            {
              onSuccess: () => {
                setNewMeal(false);
                setEditingMeal(null);
              },
            },
          )
        }
        busy={act.isPending}
      />

      <NewDaySheet open={newDay} onOpenChange={setNewDay} plan={plan} busy={act.isPending} onCreate={(v) => act.mutate({ path: `/plans/${id}/days`, body: v }, { onSuccess: (p) => { setNewDay(false); setDayId(p.days[p.days.length - 1]?.id ?? null); } })} />

      <RenameSheet open={renaming} onOpenChange={setRenaming} plan={plan} onSave={(v) => act.mutate({ method: "patch", path: `/plans/${id}`, body: v }, { onSuccess: () => setRenaming(false) })} busy={act.isPending} />
    </div>
  );
}

function DaySettings({ day, plan, act, canDelete }: { day: PlanDay; plan: Plan; act: ReturnType<typeof usePlanAction>; canDelete: boolean }) {
  const confirm = useConfirm();
  const takenByOthers = new Set(plan.days.filter((d) => d.id !== day.id).flatMap((d) => d.weekdays));
  return (
    <div className="flex flex-col gap-3 rounded-block border border-line bg-surface-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink-2">Used on</span>
        <Select
          aria-label="Day type"
          value={day.day_type}
          onChange={(e) => act.mutate({ method: "patch", path: `/plan-days/${day.id}`, body: { day_type: e.target.value } })}
          className="h-8 text-xs"
        >
          <option value="any">Any day</option>
          <option value="gym">Gym days</option>
          <option value="rest">Rest days</option>
        </Select>
        {canDelete ? (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-over hover:bg-over-soft hover:text-over"
            icon={<Trash2 className="size-3.5" />}
            onClick={async () => {
              const ok = await confirm({ title: `Delete ${day.name}?`, message: "Its meals are removed from the plan.", confirmLabel: "Delete day", destructive: true });
              if (ok) act.mutate({ method: "del", path: `/plan-days/${day.id}` });
            }}
          >
            Delete day
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Weekdays">
        <span className="mr-1 text-xs text-muted">Pin to weekdays:</span>
        {WEEKDAYS_SHORT.map((w, i) => {
          const on = day.weekdays.includes(i);
          return (
            <button
              key={w}
              aria-pressed={on}
              aria-label={WEEKDAYS[i]}
              title={takenByOthers.has(i) && !on ? `Also pinned to another day` : WEEKDAYS[i]}
              onClick={() => act.mutate({ method: "patch", path: `/plan-days/${day.id}`, body: { weekdays: on ? day.weekdays.filter((x) => x !== i) : [...day.weekdays, i] } })}
              className={cn(
                "h-7 rounded-full px-2.5 text-2xs font-semibold transition-colors",
                on ? "bg-ink text-paper" : "border border-line bg-surface text-muted hover:text-ink",
                takenByOthers.has(i) && !on && "opacity-50",
              )}
            >
              {w}
            </button>
          );
        })}
      </div>
      <p className="text-2xs text-muted">Pinned weekdays win first; otherwise the day matching today&apos;s gym/rest type is used, then an “any day” day.</p>
    </div>
  );
}

function PlanMealCard({
  meal,
  first,
  last,
  canSwap,
  onItem,
  onAdd,
  onEdit,
  onMove,
  onDelete,
}: {
  meal: PlanMeal;
  first: boolean;
  last: boolean;
  canSwap: boolean;
  onItem: (i: PlanItem) => void;
  onAdd: (k: "food" | "saved" | "swap") => void;
  onEdit: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  return (
    <article className="rounded-block border border-line bg-surface">
      <header className="flex items-center gap-2 py-2.5 pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold">
            {meal.name}
            {meal.time_of_day ? <span className="tnum ml-2 text-xs font-medium text-muted">{meal.time_of_day.slice(0, 5)}</span> : null}
          </h3>
          <MacroLine n={meal.totals} size="2xs" className="mt-0.5" />
        </div>
        <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onAdd("food")}>
          Food
        </Button>
        <Menu>
          <MenuTrigger asChild>
            <button aria-label={`Actions for ${meal.name}`} className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06] hover:text-ink">
              <MoreHorizontal className="size-[18px]" />
            </button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem icon={<Pencil />} onSelect={onEdit}>
              Rename or change time
            </MenuItem>
            <MenuItem icon={<BookmarkCheck />} onSelect={() => onAdd("saved")}>
              Load a saved meal
            </MenuItem>
            <MenuItem icon={<ArrowLeftRight />} onSelect={() => onAdd("swap")} disabled={!canSwap}>
              Swap with another meal
            </MenuItem>
            <MenuItem icon={<ArrowUp />} onSelect={() => onMove(-1)} disabled={first}>
              Move up
            </MenuItem>
            <MenuItem icon={<ArrowDown />} onSelect={() => onMove(1)} disabled={last}>
              Move down
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Trash2 />} destructive onSelect={onDelete}>
              Remove meal
            </MenuItem>
          </MenuContent>
        </Menu>
      </header>
      <ul className="border-t border-line">
        {meal.items.length ? (
          meal.items.map((it) => (
            <li key={it.id}>
              <button onClick={() => onItem(it)} className="group flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-surface-2">
                <span className="min-w-0">
                  <span className="font-medium">{it.name}</span>
                  <span className="text-muted"> · {portionText(Number(it.quantity), it.unit)}</span>
                  <span className="ml-1.5">
                    <ConfidenceMark confidence={it.confidence} compact />
                  </span>
                </span>
                <span className="tnum shrink-0 text-xs text-muted group-hover:text-ink">{fmt(it.nutrients.energy_kcal)} kcal</span>
              </button>
            </li>
          ))
        ) : (
          <li className="px-4 py-3 text-xs text-muted">Empty. Add foods or load a saved meal.</li>
        )}
      </ul>
    </article>
  );
}

function LoadSaved({ onPick }: { onPick: (id: number, replace: boolean) => void }) {
  const saved = useSavedMeals();
  const [replace, setReplace] = useState(true);
  if (!saved.data?.length) return <p className="text-sm text-muted">No saved meals yet. Create one under Recipes &amp; meals.</p>;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Replace what&apos;s in this meal now
      </label>
      <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
        {saved.data.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{m.name}</p>
              <MacroLine n={m.totals} size="2xs" />
            </div>
            <Button size="sm" variant="secondary" onClick={() => onPick(m.id, replace)}>
              Load
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MealFormSheet({ open, meal, onClose, onSave, busy }: { open: boolean; meal: PlanMeal | null; onClose: () => void; onSave: (v: { name: string; time_of_day: string | null; meal_category_id: number | null }) => void; busy: boolean }) {
  const cats = useMealCategories();
  const [name, setName] = useState("");
  const [time, setTime] = useState("");
  const [cat, setCat] = useState<number | null>(null);
  useEffect(() => {
    if (open) {
      setName(meal?.name ?? "");
      setTime(meal?.time_of_day?.slice(0, 5) ?? "");
      setCat(meal?.meal_category_id ?? null);
    }
  }, [open, meal]);
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={meal ? "Edit meal" : "Add a meal"}
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" disabled={!name.trim()} loading={busy} onClick={() => onSave({ name: name.trim(), time_of_day: time || null, meal_category_id: cat })}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pre-workout" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Time">
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Category">
            <Select
              value={cat ?? ""}
              onChange={(e) => {
                const id = e.target.value ? Number(e.target.value) : null;
                setCat(id);
                const c = cats.data?.find((x) => x.id === id);
                if (c && !name) setName(c.name);
                if (c?.default_time && !time) setTime(c.default_time.slice(0, 5));
              }}
            >
              <option value="">None</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </Sheet>
  );
}

function NewDaySheet({ open, onOpenChange, plan, onCreate, busy }: { open: boolean; onOpenChange: (o: boolean) => void; plan: Plan; onCreate: (v: { name: string; day_type: string; copy_from_day_id: number | null }) => void; busy: boolean }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("any");
  const [copy, setCopy] = useState<number | null>(null);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add a day"
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" disabled={!name.trim()} loading={busy} onClick={() => onCreate({ name: name.trim(), day_type: type, copy_from_day_id: copy })}>
            Add day
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leg day, Cheat day" />
        </Field>
        <Field label="Used on">
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="any">Any day</option>
            <option value="gym">Gym days</option>
            <option value="rest">Rest days</option>
          </Select>
        </Field>
        <Field label="Start from">
          <Select value={copy ?? ""} onChange={(e) => setCopy(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Empty meal slots</option>
            {plan.days.map((d) => (
              <option key={d.id} value={d.id}>
                Copy of {d.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Sheet>
  );
}

function RenameSheet({ open, onOpenChange, plan, onSave, busy }: { open: boolean; onOpenChange: (o: boolean) => void; plan: Plan; onSave: (v: { name: string; description: string | null }) => void; busy: boolean }) {
  const [name, setName] = useState(plan.name);
  const [desc, setDesc] = useState(plan.description ?? "");
  useEffect(() => {
    if (open) {
      setName(plan.name);
      setDesc(plan.description ?? "");
    }
  }, [open, plan]);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Plan details"
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" disabled={!name.trim()} loading={busy} onClick={() => onSave({ name: name.trim(), description: desc.trim() || null })}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Description">
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional" />
        </Field>
      </div>
    </Sheet>
  );
}
