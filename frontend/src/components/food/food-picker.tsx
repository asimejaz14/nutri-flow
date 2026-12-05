"use client";

import { Plus, Search, Star, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfidenceMark } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";
import { fmt, portionText } from "@/lib/format";
import { spring } from "@/lib/motion";
import { defaultPortion, gramsFor, nutrientsFor } from "@/lib/portion";
import type { Food } from "@/lib/types";
import { PortionEditor, type Portion } from "./portion-editor";
import { useFoodSearch, useQuickFoods } from "./use-food-search";

export function FoodPicker({
  onPick,
  actionLabel = "Add",
  autoFocus,
  showQuick = true,
  onNotFound,
  initialQuery = "",
  excludeId,
}: {
  onPick: (food: Food, portion: Portion) => void;
  actionLabel?: string;
  autoFocus?: boolean;
  showQuick?: boolean;
  onNotFound?: (q: string) => void;
  initialQuery?: string;
  excludeId?: number;
}) {
  const [q, setQ] = useState(initialQuery);
  const searching = q.trim().length > 0;
  const results = useFoodSearch(q, { limit: 25, enabled: searching });
  const quick = useQuickFoods(showQuick && !searching);
  const [open, setOpen] = useState<number | null>(null);

  const sections: { title: string; foods: Food[] }[] = searching
    ? [{ title: "", foods: results.data?.items ?? [] }]
    : [
        { title: "Recent", foods: quick.data?.recent ?? [] },
        { title: "Favourites", foods: (quick.data?.favorites ?? []).filter((f) => !quick.data?.recent.some((r) => r.id === f.id)) },
      ];

  const loading = searching ? results.isPending : quick.isPending;
  const empty = !loading && sections.every((s) => s.foods.length === 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          autoFocus={autoFocus}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(null);
          }}
          placeholder="Search foods — e.g. roti, daal, chicken karahi"
          aria-label="Search foods"
          className="h-11 w-full rounded-ctl border border-line-strong bg-surface pl-9 pr-9 text-sm placeholder:text-faint focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
        />
        {q ? (
          <button onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-ink/[0.06]">
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : null}

      {sections.map((s) =>
        s.foods.length ? (
          <div key={s.title || "results"}>
            {s.title ? <p className="mb-1 px-1 text-xs font-semibold text-muted">{s.title}</p> : null}
            <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
              {s.foods
                .filter((f) => f.id !== excludeId)
                .map((f) => (
                  <FoodRow
                    key={`${s.title}-${f.id}`}
                    food={f}
                    open={open === f.id}
                    onToggle={() => setOpen(open === f.id ? null : f.id)}
                    onPick={(p) => {
                      onPick(f, p);
                      setOpen(null);
                    }}
                    actionLabel={actionLabel}
                  />
                ))}
            </ul>
          </div>
        ) : null,
      )}

      {empty ? (
        <div className="rounded-block border border-dashed border-line-strong px-4 py-5 text-sm text-muted">
          {searching ? (
            <>
              Nothing matches <span className="font-semibold text-ink">“{q}”</span> in your library.
            </>
          ) : (
            "Foods you log or favourite show up here for one-tap logging. Start by searching above."
          )}
        </div>
      ) : null}

      {searching && onNotFound && !loading ? (
        <button onClick={() => onNotFound(q)} className="self-start text-xs font-semibold text-accent underline-offset-4 hover:underline">
          Can&apos;t find it? Log “{q}” as an estimate
        </button>
      ) : null}
    </div>
  );
}

function FoodRow({
  food,
  open,
  onToggle,
  onPick,
  actionLabel,
}: {
  food: Food;
  open: boolean;
  onToggle: () => void;
  onPick: (p: Portion) => void;
  actionLabel: string;
}) {
  const [portion, setPortion] = useState<Portion>(() => defaultPortion(food));
  const d = defaultPortion(food);
  const kcal = nutrientsFor(food, gramsFor(food, d.quantity, d.unit, d.serving_unit_id)).energy_kcal;
  const valid = gramsFor(food, portion.quantity, portion.unit, portion.serving_unit_id) !== null;

  return (
    <li>
      <div className={cn("flex items-center gap-2 pr-2 transition-colors", open ? "bg-surface-2" : "hover:bg-surface-2")}>
        <button onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 flex-col items-start px-3.5 py-2.5 text-left">
          <span className="flex w-full items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{food.name}</span>
            {food.is_favorite ? <Star className="size-3 shrink-0 fill-carbs text-carbs" aria-label="Favourite" /> : null}
            <ConfidenceMark confidence={food.confidence} />
          </span>
          <span className="tnum truncate text-xs text-muted">
            {portionText(d.quantity, d.unit)} · {fmt(kcal)} kcal
            {food.brand ? ` · ${food.brand}` : food.category ? ` · ${food.category}` : ""}
            {!food.is_system ? " · yours" : ""}
          </span>
        </button>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => onPick(d)}
          aria-label={`${actionLabel} ${portionText(d.quantity, d.unit)} of ${food.name}`}
          title={`${actionLabel} ${portionText(d.quantity, d.unit)}`}
          className="grid size-9 shrink-0 place-items-center rounded-full text-accent transition-colors hover:bg-accent-soft"
        >
          <Plus className="size-5" strokeWidth={2.4} />
        </motion.button>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} className="overflow-hidden bg-surface-2">
            <div className="flex flex-col gap-3 px-3.5 pb-3.5 pt-1">
              <PortionEditor food={food} value={portion} onChange={setPortion} />
              <Button variant="primary" size="sm" disabled={!valid} onClick={() => onPick(portion)} className="self-end">
                {actionLabel}
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </li>
  );
}
