"use client";

import { useMutation } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FoodPicker } from "@/components/food/food-picker";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Stepper } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { fmt, portionText } from "@/lib/format";
import { useMealCategories, useRefreshNutrition } from "@/lib/queries";
import type { Food, FoodLog } from "@/lib/types";

interface Row {
  id?: number;
  name: string;
  food_id: number | null;
  recipe_id: number | null;
  quantity: number;
  origQuantity?: number;
  unit: string;
  serving_unit_id: number | null;
  kcal: number;
  isEstimate: boolean;
  food?: Food;
}

/** Edit a journal entry. Untouched items keep their original nutrition snapshot. */
export function LogEditSheet({ log, onClose }: { log: FoodLog | null; onClose: () => void }) {
  const cats = useMealCategories();
  const refresh = useRefreshNutrition();
  const confirm = useConfirm();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [cat, setCat] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!log) return;
    setDate(log.log_date);
    setTime(log.logged_time?.slice(0, 5) ?? "");
    setCat(log.meal_category_id);
    setNote(log.note ?? "");
    setRows(
      log.items.map((i) => ({
        id: i.id,
        name: i.name,
        food_id: i.food_id,
        recipe_id: i.recipe_id,
        quantity: Number(i.quantity),
        origQuantity: Number(i.quantity),
        unit: i.unit,
        serving_unit_id: null,
        kcal: i.nutrients.energy_kcal,
        isEstimate: i.is_estimate && !i.food_id && !i.recipe_id,
      })),
    );
  }, [log]);

  const save = useMutation({
    mutationFn: () =>
      api.patch<FoodLog>(`/logs/${log!.id}`, {
        log_date: date,
        logged_time: time || null,
        meal_category_id: cat,
        note: note.trim() || null,
        items: rows.map((r) =>
          r.id && r.quantity === r.origQuantity
            ? { id: r.id, keep_snapshot: true, quantity: r.quantity, unit: r.unit }
            : { food_id: r.food_id, recipe_id: r.recipe_id, quantity: r.quantity, unit: r.unit, serving_unit_id: r.serving_unit_id },
        ),
      }),
    onSuccess: () => {
      refresh();
      toast.success("Entry updated");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/logs/${log!.id}`),
    onSuccess: () => {
      refresh();
      toast("Entry deleted");
      onClose();
    },
  });

  const total = rows.reduce((s, r) => s + (r.origQuantity ? (r.kcal * r.quantity) / r.origQuantity : r.kcal), 0);

  return (
    <Sheet
      open={!!log}
      onOpenChange={(o) => !o && onClose()}
      title="Edit entry"
      description="Changing an amount recalculates that item from the food's current values."
      size="md"
      footer={
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            className="text-over hover:bg-over-soft hover:text-over"
            icon={<Trash2 className="size-4" />}
            onClick={async () => {
              if (await confirm({ title: "Delete this entry?", message: "It's removed from your journal and day totals.", confirmLabel: "Delete", destructive: true })) remove.mutate();
            }}
          >
            Delete
          </Button>
          <div className="flex items-center gap-3">
            <span className="tnum text-xs text-muted">≈ {fmt(total)} kcal</span>
            <Button variant="primary" loading={save.isPending} disabled={!rows.length} onClick={() => save.mutate()}>
              Save
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time">
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Meal" className="col-span-2 sm:col-span-1">
            <Select value={cat ?? ""} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : null)}>
              <option value="">No meal</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ul className="divide-y divide-line overflow-hidden rounded-block border border-line">
          {rows.map((r, i) => (
            <li key={r.id ?? `new${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-semibold">{r.name}</p>
                <p className="tnum text-xs text-muted">
                  {r.isEstimate ? "Your estimate" : portionText(r.quantity, r.unit)} · {fmt(r.origQuantity ? (r.kcal * r.quantity) / r.origQuantity : r.kcal)} kcal
                </p>
              </div>
              {!r.isEstimate ? (
                <Stepper label={`Amount of ${r.name}`} value={r.quantity} step={r.unit === "g" || r.unit === "ml" ? 10 : 0.5} onChange={(q) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: q } : x)))} className="h-9" />
              ) : null}
              <button aria-label={`Remove ${r.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="grid size-9 place-items-center rounded-full text-muted hover:bg-over-soft hover:text-over">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="quiet" icon={<Plus className="size-4" />} className="self-start" onClick={() => setAdding(true)}>
          Add a food
        </Button>
        <Field label="Note">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where, how hungry, anything worth remembering" />
        </Field>
      </div>
      <Sheet open={adding} onOpenChange={setAdding} title="Add to entry" size="md">
        <FoodPicker
          autoFocus
          onPick={(food, p) => {
            const g = food.servings.find((s) => s.id === p.serving_unit_id)?.grams ?? (p.unit === "g" ? 1 : 0);
            setRows((all) => [...all, { name: food.name, food_id: food.id, recipe_id: null, ...p, kcal: (Number(food.per_100g.energy_kcal) * Number(g) * p.quantity) / 100, isEstimate: false, food }]);
            setAdding(false);
          }}
        />
      </Sheet>
    </Sheet>
  );
}
