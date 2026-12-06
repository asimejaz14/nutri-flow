"use client";
import {
  ArrowCounterClockwise, ArrowsClockwise, Check, CheckSquare, DotsThree, Plus, Prohibit, Scales, Square, Swap, Trash, ArrowUUpLeft, UsersThree,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useConfirm } from "@/components/ui/dialog";
import { Menu } from "@/components/ui/menu";
import { Mark } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { FoodIcon } from "@/components/food/food-icon";
import { FoodPicker } from "@/components/food/food-picker";
import { MacroInline } from "@/components/charts/macro-bar";
import { api } from "@/lib/api";
import { hhmm } from "@/lib/dates";
import { kcal, portion } from "@/lib/format";
import { t } from "@/lib/motion";
import { useDayMutation, useHousehold } from "@/lib/queries";
import type { Day, DayItem, DayMeal, HouseholdMember } from "@/lib/types";
import { AdjustSheet, ReplaceSheet, SwapSheet } from "./item-sheets";

export function MealTimeline({ day, editable }: { day: Day; editable: boolean }) {
  const d = day.date;
  const confirm = useConfirm();
  const [replacing, setReplacing] = useState<DayItem | null>(null);
  const [adjusting, setAdjusting] = useState<DayItem | null>(null);
  const [swapping, setSwapping] = useState<DayMeal | null>(null);
  const [adding, setAdding] = useState<DayMeal | null>(null);

  const eat = useDayMutation(d, (id: number) => api(`/days/${d}/meals/${id}/eat`, { method: "POST", json: {} }), "Logged to your journal");
  const status = useDayMutation(d, (v: { id: number; status: string }) => api(`/days/${d}/meals/${v.id}/status`, { method: "POST", json: { status: v.status } }));
  const replace = useDayMutation(d, (v: { id: number; food_id: number; quantity: number; unit: string }) =>
    api(`/days/${d}/items/${v.id}/replace`, { method: "PUT", json: v }), "Replaced for today");
  const adjust = useDayMutation(d, (v: { id: number; quantity: number; unit: string }) => api(`/days/${d}/items/${v.id}/adjust`, { method: "PUT", json: v }), "Portion updated");
  const revert = useDayMutation(d, (id: number) => api(`/days/${d}/items/${id}/revert`, { method: "POST" }), "Restored to plan");
  const remove = useDayMutation(d, (id: number) => api(`/days/${d}/items/${id}`, { method: "DELETE" }));
  const swap = useDayMutation(d, (v: { a: number; b: number }) => api(`/days/${d}/swap`, { method: "POST", json: { meal_a: v.a, meal_b: v.b } }), "Meals swapped");
  const addItem = useDayMutation(d, (v: { meal: number; food_id?: number; recipe_id?: number; quantity: number; unit: string }) =>
    api(`/days/${d}/meals/${v.meal}/items`, { method: "POST", json: v }), "Added to meal");
  const household = useHousehold();
  const share = useDayMutation(d, (v: { id: number; shared_with: number[] | null }) => api(`/days/${d}/meals/${v.id}/sharing`, { method: "PUT", json: { shared_with: v.shared_with } }));
  const unlog = useDayMutation(d, async (logId: number) => { await api(`/logs/${logId}`, { method: "DELETE" }); return api(`/days/${d}`); }, "Moved back to planned");

  if (!day.meals.length) return null;
  return (
    <>
      <ol className="flex flex-col gap-3">
        <AnimatePresence initial={false}>
          {day.meals.map((m) => (
            <motion.li key={m.id} layout="position" transition={t.layout} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="grid grid-cols-[52px_minmax(0,1fr)] md:grid-cols-[64px_minmax(0,1fr)] gap-3">
              <div className="pt-5 flex flex-col items-start">
                <span className="display text-[17px] md:text-[19px] font-normal leading-none tracking-[-0.02em]">{m.scheduled_time ? hhmm(m.scheduled_time).replace(/\s?[AP]M/i, "") : "—"}</span>
                <span className="text-[10.5px] font-bold text-ink-3 mt-1">{m.scheduled_time ? (hhmm(m.scheduled_time).match(/[AP]M/i)?.[0] ?? "") : ""}</span>
              </div>
              <MealCard
                meal={m} members={household.data ?? []} onShare={(ids) => share.mutate({ id: m.id, shared_with: ids })} editable={editable && m.status !== "eaten"} canLog={editable}
                onEat={() => eat.mutate(m.id)} eating={eat.isPending && eat.variables === m.id}
                onSkip={() => status.mutate({ id: m.id, status: m.status === "skipped" ? "planned" : "skipped" })}
                onSwap={() => setSwapping(m)} onAdd={() => setAdding(m)}
                onUnlog={async () => m.log_id && (await confirm({ title: "Move back to planned?", body: "This removes the journal entry for this meal. The meal stays in your plan for today.", confirmLabel: "Remove entry" })) && unlog.mutate(m.log_id)}
                onReplace={setReplacing} onAdjust={setAdjusting}
                onRevert={(it) => revert.mutate(it.id)}
                onRemove={async (it) => (await confirm({ title: `Remove ${it.name}?`, body: "Only today's meal changes. Your plan is untouched.", confirmLabel: "Remove", danger: true })) && remove.mutate(it.id)}
              />
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <ReplaceSheet date={d} item={replacing} onClose={() => setReplacing(null)} pending={replace.isPending}
        onConfirm={(v) => replacing && replace.mutate({ id: replacing.id, ...v }, { onSuccess: () => setReplacing(null) })} />
      <AdjustSheet item={adjusting} onClose={() => setAdjusting(null)} pending={adjust.isPending}
        onConfirm={(q, unit) => adjusting && adjust.mutate({ id: adjusting.id, quantity: q, unit }, { onSuccess: () => setAdjusting(null) })} />
      <SwapSheet meal={swapping} meals={day.meals} onClose={() => setSwapping(null)} pending={swap.isPending}
        onConfirm={(other) => swapping && swap.mutate({ a: swapping.id, b: other }, { onSuccess: () => setSwapping(null) })} />
      <Sheet open={!!adding} onClose={() => setAdding(null)} title={`Add to ${adding?.name ?? ""}`} description="Added for today only.">
        <FoodPicker includeRecipes onPick={(p) => {
          if (!adding) return;
          if (p.kind === "food") addItem.mutate({ meal: adding.id, food_id: p.food.id, quantity: p.food.default_unit === "g" ? 100 : 1, unit: p.food.default_unit }, { onSuccess: () => setAdding(null) });
          if (p.kind === "recipe") addItem.mutate({ meal: adding.id, recipe_id: p.recipe.id, quantity: 1, unit: "serving" }, { onSuccess: () => setAdding(null) });
        }} />
      </Sheet>
    </>
  );
}

function MealCard({
  meal, members, onShare, editable, canLog, onEat, eating, onSkip, onSwap, onAdd, onUnlog, onReplace, onAdjust, onRevert, onRemove,
}: {
  meal: DayMeal; members: HouseholdMember[]; onShare: (ids: number[] | null) => void; editable: boolean; canLog: boolean; onEat: () => void; eating: boolean; onSkip: () => void; onSwap: () => void; onAdd: () => void; onUnlog: () => void;
  onReplace: (i: DayItem) => void; onAdjust: (i: DayItem) => void; onRevert: (i: DayItem) => void; onRemove: (i: DayItem) => void;
}) {
  const eaten = meal.status === "eaten";
  const skipped = meal.status === "skipped";
  const total = eaten && meal.eaten_totals ? meal.eaten_totals : meal.planned_totals;
  const canEat = editable && !skipped && meal.items.length > 0;
  return (
    <article className={cn("card overflow-hidden transition-opacity duration-200", skipped && "opacity-55", !eaten && !skipped && "ring-1 ring-dashed ring-transparent")}>
      <header className="flex items-center gap-3 pl-5 pr-3 pt-4 pb-1">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="display text-[19px] font-medium tracking-[-0.025em]">{meal.name}</h3>
            {eaten && <Mark tone="accent">Eaten</Mark>}
            {skipped && <Mark>Skipped</Mark>}
            {meal.is_modified && !eaten && <Mark tone="warn" title="Changed from your plan for today">Modified</Mark>}
            {!meal.from_plan && <Mark>Added</Mark>}
          </div>
          {members.some((x) => x.is_active) && <EatersChip meal={meal} members={members} editable={editable} onShare={onShare} />}
          <div className="text-[12.5px] text-ink-3 num mt-0.5">
            <span className={cn("font-bold", eaten ? "text-ink" : "text-ink-2")}>{kcal(total.kcal)} kcal</span> {eaten ? "eaten" : "planned"} · {meal.items.length} {meal.items.length === 1 ? "item" : "items"}
          </div>
        </div>
        {canLog && (
          <Menu items={[
            ...(editable ? [
              { label: "Swap with another meal", icon: <Swap size={15} />, onSelect: onSwap },
              { label: "Add food", icon: <Plus size={15} />, onSelect: onAdd },
              { label: skipped ? "Un-skip" : "Skip this meal", icon: <Prohibit size={15} />, onSelect: onSkip },
            ] : []),
            ...(eaten ? [{ label: "Move back to planned", icon: <ArrowUUpLeft size={15} />, onSelect: onUnlog }] : []),
          ]} trigger={({ toggle, open }) => (
            <Button size="icon-sm" variant="ghost" aria-label={`${meal.name} actions`} aria-expanded={open} onClick={toggle}><DotsThree size={20} weight="bold" /></Button>
          )} />
        )}
        {canLog && (canEat || eaten) && (
          <button onClick={canEat ? onEat : undefined} disabled={!canEat || eating} aria-label={eaten ? "Eaten" : `Mark ${meal.name} eaten`}
            className={cn("pressable size-10 rounded-full grid place-items-center transition-colors",
              eaten ? "bg-accent text-accent-ink" : "ring-2 ring-dashed ring-line-strong text-ink-3 hover:ring-ink hover:text-ink hover:bg-surface-2")}>
            {eating ? <span className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin" /> : <Check size={17} weight="bold" />}
          </button>
        )}
      </header>
      <ul className="px-3 pb-2 pt-1">
        {meal.items.map((it) => (
          <ItemRow key={it.id} item={it} editable={editable} onReplace={() => onReplace(it)} onAdjust={() => onAdjust(it)} onRevert={() => onRevert(it)} onRemove={() => onRemove(it)} />
        ))}
        {!meal.items.length && <li className="px-2 py-3 text-[13px] text-ink-3">No foods in this meal.</li>}
      </ul>
      <footer className="flex items-center gap-2 px-5 py-3 border-t border-line">
        <MacroInline n={total} className="flex-1" />
        {editable && skipped && <Button size="sm" variant="ghost" onClick={onSkip}><ArrowCounterClockwise size={14} />Un-skip</Button>}
        {canEat && <Button size="sm" variant="primary" loading={eating} onClick={onEat}>Mark eaten</Button>}
      </footer>
    </article>
  );
}

function ItemRow({ item, editable, onReplace, onAdjust, onRevert, onRemove }: { item: DayItem; editable: boolean; onReplace: () => void; onAdjust: () => void; onRevert: () => void; onRemove: () => void }) {
  const changed = item.change_type !== "original" && item.change_type !== "added";
  return (
    <li className="group flex items-center gap-3 px-2 py-2 rounded-[14px] hover:bg-surface-2 transition-colors min-h-[var(--row-h)]">
      <FoodIcon category={item.category} kind={item.kind} size={38} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[14px] font-semibold text-ink truncate">{item.name}</span>
          {item.data_quality === "estimate" && <Mark tone="warn" title="Nutrition values are estimates">Est.</Mark>}
          {item.change_type === "added" && <Mark>Added</Mark>}
        </div>
        <div className="text-[12px] text-ink-3 flex items-center gap-1.5 min-w-0">
          <span className="num">{portion(item.quantity, item.unit)}</span>
          {changed && item.original && (
            <span className="truncate">
              · was{" "}
              <span className="line-through decoration-ink-3/50">
                {item.change_type === "replaced" ? `${item.original.name} ` : ""}{item.original.quantity != null && item.original.unit ? portion(item.original.quantity, item.original.unit) : ""}
              </span>
            </span>
          )}
        </div>
      </div>
      <span className="num text-[13.5px] font-bold text-ink-2">{kcal(item.nutrients.kcal)}</span>
      {editable && (
        <Menu items={[
          { label: "Replace food", icon: <ArrowsClockwise size={15} />, onSelect: onReplace },
          { label: "Adjust portion", icon: <Scales size={15} />, onSelect: onAdjust },
          ...(changed ? [{ label: "Restore planned food", icon: <ArrowCounterClockwise size={15} />, onSelect: onRevert }] : []),
          "divider" as const,
          { label: "Remove for today", icon: <Trash size={15} />, onSelect: onRemove, danger: true },
        ]} trigger={({ toggle, open }) => (
          <button aria-label={`Edit ${item.name}`} aria-expanded={open} onClick={toggle} data-open={open}
            className="pressable size-8 grid place-items-center rounded-full text-ink-3 hover:text-ink hover:bg-surface-3 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 data-[open=true]:opacity-100">
            <DotsThree size={18} weight="bold" />
          </button>
        )} />
      )}
    </li>
  );
}

/** Who's eating this meal with you. Changing it only affects cooking quantities, never your own numbers. */
function EatersChip({ meal, members, editable, onShare }: { meal: DayMeal; members: HouseholdMember[]; editable: boolean; onShare: (ids: number[] | null) => void }) {
  const eaters = meal.eaters ?? [];
  const ids = eaters.map((e) => e.id);
  const factor = 1 + eaters.reduce((s, e) => s + e.portion_factor, 0);
  const label = eaters.length ? `You + ${eaters.map((e) => e.name).join(", ")}` : "Just you";
  const chip = (
    <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-surface-2 text-[11.5px] font-bold text-ink-2">
      <UsersThree size={13} weight="bold" />{label}{eaters.length > 0 && <span className="text-ink-3 num">· cook ×{factor.toFixed(2).replace(/\.?0+$/, "")}</span>}
    </span>
  );
  if (!editable) return <div className="mt-1.5">{chip}</div>;
  const active = members.filter((m) => m.is_active);
  return (
    <div className="mt-1.5">
      <Menu align="start" label="Who's eating" items={[
        ...active.map((m) => ({
          label: m.name, icon: ids.includes(m.id) ? <CheckSquare size={15} weight="fill" /> : <Square size={15} />,
          onSelect: () => onShare(ids.includes(m.id) ? ids.filter((x) => x !== m.id) : [...ids, m.id]),
        })),
        "divider" as const,
        { label: "Just me for this meal", icon: <UsersThree size={15} />, onSelect: () => onShare([]) },
        ...(meal.shared_with != null ? [{ label: "Use household defaults", icon: <ArrowCounterClockwise size={15} />, onSelect: () => onShare(null) }] : []),
      ]} trigger={({ toggle, open }) => (
        <button onClick={toggle} aria-expanded={open} aria-label={`Who's eating ${meal.name}: ${label}`} className="pressable rounded-full hover:ring-1 hover:ring-line-strong">{chip}</button>
      )} />
    </div>
  );
}
