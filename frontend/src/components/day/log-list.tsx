"use client";
import { DotsThree, PencilSimple, Trash, WarningCircle } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { Menu } from "@/components/ui/menu";
import { Mark } from "@/components/ui/misc";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Sheet } from "@/components/ui/sheet";
import { Field, Input, Select } from "@/components/ui/field";
import { MacroInline } from "@/components/charts/macro-bar";
import { api } from "@/lib/api";
import { timeOf } from "@/lib/dates";
import { kcal, portion, unitLabel } from "@/lib/format";
import { listItem } from "@/lib/motion";
import { errorText, useInvalidateDay, useMealCategories } from "@/lib/queries";
import type { FoodLog } from "@/lib/types";
import { stepFor } from "@/lib/units";

const ENTRY_LABEL: Record<string, string> = {
  planned_meal: "From plan", meal: "Saved meal", recipe: "Recipe", restaurant: "Restaurant / estimate", natural_language: "Described", quick: "Quick", food: "",
};

/** Chronological food journal entries. */
export function LogList({ logs, date, showPlanned = true }: { logs: FoodLog[]; date: string; showPlanned?: boolean }) {
  const confirm = useConfirm();
  const invalidate = useInvalidateDay();
  const [editing, setEditing] = useState<FoodLog | null>(null);
  const del = useMutation({
    mutationFn: (id: number) => api(`/logs/${id}`, { method: "DELETE" }),
    onSuccess: () => { invalidate(date); toast.success("Entry deleted"); },
    onError: (e) => toast.error(errorText(e)),
  });
  const list = showPlanned ? logs : logs.filter((l) => !l.day_meal_id);
  return (
    <>
      <ul className="flex flex-col">
        <AnimatePresence initial={false}>
          {list.map((l) => (
            <motion.li key={l.id} layout variants={listItem} initial="hidden" animate="show" exit="exit" className="group py-3.5 border-b border-line last:border-0">
              <div className="flex items-start gap-3">
                <span className="num text-[12px] font-bold text-ink-3 w-14 pt-1 shrink-0">{timeOf(l.logged_at)}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[14.5px] font-bold">{l.title || l.meal_category || "Uncategorised"}</span>
                    {l.title && l.meal_category && <span className="text-[12px] text-ink-3">{l.meal_category}</span>}
                    {ENTRY_LABEL[l.entry_type] && <span className="text-[12px] text-ink-3">· {ENTRY_LABEL[l.entry_type]}</span>}
                    {l.has_estimates && <Mark tone="warn"><WarningCircle size={11} weight="fill" />Estimate</Mark>}
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {l.items.map((i) => (
                      <li key={i.id} className="flex items-baseline gap-2 text-[13px]">
                        <span className="text-ink-2 truncate">{i.name}</span>
                        <span className="num text-[12px] text-ink-3 shrink-0">{i.unit === "serving" && i.is_estimate && !i.food_id ? "" : portion(i.quantity, i.unit)}</span>
                        <span className="flex-1 border-b border-dotted border-line translate-y-[-3px]" />
                        <span className="num text-[12px] text-ink-2">{kcal(i.nutrients.kcal)}</span>
                      </li>
                    ))}
                  </ul>
                  <MacroInline n={l.totals} className="mt-2" />
                </div>
                <div className="flex items-start gap-1">
                  <span className="display text-[22px] font-light leading-none pt-0.5 tracking-[-0.03em]">{kcal(l.totals.kcal)}</span>
                  <Menu items={[
                    { label: "Edit entry", icon: <PencilSimple size={15} />, onSelect: () => setEditing(l) },
                    { label: "Delete entry", icon: <Trash size={15} />, danger: true, onSelect: async () => {
                      if (await confirm({ title: "Delete this entry?", body: l.day_meal_id ? "The planned meal will return to “planned”." : "Daily totals update immediately.", confirmLabel: "Delete", danger: true })) del.mutate(l.id);
                    } },
                  ]} trigger={({ toggle, open }) => (
                    <Button size="icon-sm" variant="ghost" aria-label="Entry actions" aria-expanded={open} onClick={toggle}><DotsThree size={16} weight="bold" /></Button>
                  )} />
                </div>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <EditLogSheet log={editing} onClose={() => setEditing(null)} />
    </>
  );
}

type EditItem = { food_id: number | null; recipe_id: number | null; name: string; quantity: number | ""; unit: string; is_estimate: boolean; nutrients: FoodLog["items"][number]["nutrients"] };

function EditLogSheet({ log, onClose }: { log: FoodLog | null; onClose: () => void }) {
  const cats = useMealCategories();
  const invalidate = useInvalidateDay();
  const [items, setItems] = useState<EditItem[]>([]);
  const [meta, setMeta] = useState({ date: "", time: "", cat: "" as string, note: "" });
  const [openId, setOpenId] = useState<number | null>(null);
  if (log && openId !== log.id) {
    setOpenId(log.id);
    setItems(log.items.map((i) => ({ food_id: i.food_id, recipe_id: i.recipe_id, name: i.name, quantity: i.quantity, unit: i.unit, is_estimate: i.is_estimate, nutrients: i.nutrients })));
    const dt = new Date(log.logged_at);
    setMeta({ date: log.date, time: `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`, cat: log.meal_category_id ? String(log.meal_category_id) : "", note: log.note ?? "" });
  }
  const save = useMutation({
    mutationFn: () => api(`/logs/${log!.id}`, {
      method: "PATCH",
      json: {
        date: meta.date, time: meta.time || null, meal_category_id: meta.cat ? Number(meta.cat) : null, note: meta.note || null,
        items: items.map((i) => i.food_id || i.recipe_id
          ? { food_id: i.food_id ?? undefined, recipe_id: i.recipe_id ?? undefined, quantity: i.quantity, unit: i.unit }
          : { estimate: { name: i.name, ...i.nutrients }, quantity: 1, unit: "serving" }),
      },
    }),
    onSuccess: () => { invalidate(); toast.success("Entry updated"); onClose(); setOpenId(null); },
    onError: (e) => toast.error(errorText(e)),
  });
  const close = () => { onClose(); setOpenId(null); };
  return (
    <Sheet open={!!log} onClose={close} title="Edit entry" description="Totals are recalculated from your food database."
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!items.length || items.some((i) => i.quantity === "")} onClick={() => save.mutate()}>Save changes</Button></>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><Input type="date" value={meta.date} onChange={(e) => setMeta({ ...meta, date: e.target.value })} /></Field>
          <Field label="Time"><Input type="time" value={meta.time} onChange={(e) => setMeta({ ...meta, time: e.target.value })} /></Field>
        </div>
        <Field label="Meal">
          <Select value={meta.cat} onChange={(e) => setMeta({ ...meta, cat: e.target.value })}>
            <option value="">—</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <div className="flex flex-col">
          {items.map((it, idx) => (
            <div key={idx} className="py-3 border-b border-line last:border-0 flex items-center gap-2">
              <span className="flex-1 min-w-0 text-[14px] truncate">{it.name}{it.is_estimate && <Mark tone="warn" className="ml-2">Estimate</Mark>}</span>
              {it.food_id || it.recipe_id ? (
                <>
                  <NumberStepper size="sm" className="w-32" value={it.quantity} step={stepFor(it.unit)} onChange={(v) => setItems((xs) => xs.map((x, j) => (j === idx ? { ...x, quantity: v } : x)))} />
                  <span className="text-[12px] text-ink-3 w-14">{unitLabel(it.unit, 2)}</span>
                </>
              ) : <span className="num text-[13px] text-ink-2">{kcal(it.nutrients.kcal)} kcal</span>}
              <Button size="icon-sm" variant="ghost" aria-label={`Remove ${it.name}`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== idx))}><Trash size={14} /></Button>
            </div>
          ))}
          {!items.length && <p className="text-[13px] text-ink-3 py-3">An entry needs at least one food — delete the entry instead.</p>}
        </div>
        <Field label="Note" optional><Input value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} /></Field>
      </div>
    </Sheet>
  );
}
