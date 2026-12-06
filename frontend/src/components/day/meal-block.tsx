"use client";

import { ArrowLeftRight, BookmarkPlus, Check, CircleSlash, MoreHorizontal, Plus, RotateCcw, Trash2, Undo2, Replace } from "lucide-react";
import { motion } from "motion/react";
import { MacroLine } from "@/components/food/macro-line";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ConfidenceMark } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { fmt, portionText, timeLabel } from "@/lib/format";
import { fadeUp } from "@/lib/motion";
import type { DayMeal, FoodLog, PlanItem } from "@/lib/types";

const changeCopy: Record<string, string> = {
  replaced: "Replaced",
  added: "Added",
  adjusted: "Adjusted",
  swapped_in: "Moved here",
};

export function TimelineRow({ time, done, muted, children }: { time: string | null; done?: boolean; muted?: boolean; children: React.ReactNode }) {
  return (
    <motion.li variants={fadeUp} className="relative grid grid-cols-[4rem_minmax(0,1fr)] gap-5 sm:grid-cols-[4.5rem_minmax(0,1fr)]">
      <div className="relative flex flex-col items-end pt-4">
        <span className={cn("tnum whitespace-nowrap text-2xs font-semibold", muted ? "text-faint" : "text-muted")}>{time ? timeLabel(time) : ""}</span>
        <span
          aria-hidden
          className={cn(
            "absolute -right-[15px] top-[19px] size-[10px] rounded-full border-2",
            done ? "border-accent bg-accent" : muted ? "border-line-strong bg-paper" : "border-ink/40 bg-paper",
          )}
        />
      </div>
      <div className="min-w-0 pb-3">{children}</div>
    </motion.li>
  );
}

export function MealBlock({
  meal,
  log,
  otherMeals,
  onLog,
  onItem,
  onAction,
  onDeleteLog,
  busy,
}: {
  meal: DayMeal;
  log?: FoodLog;
  otherMeals: DayMeal[];
  onLog: () => void;
  onItem: (item: PlanItem) => void;
  onAction: (a: "add" | "replace" | "swap" | "skip" | "unskip" | "save") => void;
  onDeleteLog: () => void;
  busy?: boolean;
}) {
  const done = meal.status === "completed";
  const skipped = meal.status === "skipped";
  const items = meal.items.filter((i) => !i.deleted);
  const removed = meal.items.filter((i) => i.deleted);

  return (
    <TimelineRow time={log?.logged_time ?? meal.time_of_day} done={done} muted={skipped}>
      <article
        className={cn(
          "rounded-block border transition-colors",
          done ? "border-line bg-surface" : skipped ? "border-dashed border-line-strong bg-transparent" : "border-line bg-surface",
        )}
      >
        <header className="flex items-center gap-2 py-2.5 pl-4 pr-2">
          <div className="min-w-0 flex-1">
            <h3 className={cn("flex items-center gap-2 text-sm font-bold", skipped && "text-muted line-through decoration-1")}>
              <span className="truncate">{meal.name}</span>
              {done ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-px text-2xs font-semibold text-accent no-underline">
                  <Check className="size-3" strokeWidth={3} /> Eaten
                </span>
              ) : skipped ? (
                <span className="text-2xs font-semibold text-muted no-underline">Skipped</span>
              ) : meal.is_modified ? (
                <span className="text-2xs font-semibold text-muted">Changed today</span>
              ) : null}
            </h3>
            {!skipped ? <MacroLine n={done && log ? log.totals : meal.totals} size="2xs" className="mt-0.5" /> : null}
          </div>
          {!done && !skipped ? (
            <Button size="sm" variant="primary" icon={<Check className="size-3.5" strokeWidth={3} />} onClick={onLog} loading={busy} disabled={!items.length}>
              <span className="hidden sm:inline">Log as planned</span>
              <span className="sm:hidden">Log</span>
            </Button>
          ) : null}
          <Menu>
            <MenuTrigger asChild>
              <button aria-label={`More actions for ${meal.name}`} className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink">
                <MoreHorizontal className="size-[18px]" />
              </button>
            </MenuTrigger>
            <MenuContent>
              {done ? (
                <>
                  <MenuItem icon={<BookmarkPlus />} onSelect={() => onAction("save")}>
                    Save as a meal
                  </MenuItem>
                  <MenuItem icon={<Undo2 />} onSelect={onDeleteLog} destructive>
                    Undo log
                  </MenuItem>
                </>
              ) : skipped ? (
                <MenuItem icon={<RotateCcw />} onSelect={() => onAction("unskip")}>
                  Bring back
                </MenuItem>
              ) : (
                <>
                  <MenuItem icon={<Plus />} onSelect={() => onAction("add")}>
                    Add a food
                  </MenuItem>
                  <MenuItem icon={<Replace />} onSelect={() => onAction("replace")}>
                    Replace with a saved meal
                  </MenuItem>
                  <MenuItem icon={<ArrowLeftRight />} onSelect={() => onAction("swap")} disabled={!otherMeals.length}>
                    Swap with another meal
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem icon={<CircleSlash />} onSelect={() => onAction("skip")}>
                    Skip this meal
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </header>

        {!skipped ? (
          <ul className="border-t border-line">
            {done && log
              ? log.items.map((it) => (
                  <li key={it.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 truncate">
                      {it.name}
                      <span className="text-muted"> · {portionText(it.quantity, it.unit)}</span>
                      {it.is_estimate ? <span className="ml-1.5 text-2xs font-semibold text-warn">≈</span> : null}
                    </span>
                    <span className="tnum shrink-0 text-xs text-muted">{fmt(it.nutrients.energy_kcal)} kcal</span>
                  </li>
                ))
              : items.map((it) => (
                  <li key={it.ref ?? it.id}>
                    <button onClick={() => onItem(it)} className="group flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left text-sm transition-colors hover:bg-surface-2">
                      <span className="min-w-0">
                        <span className="font-medium">{it.name}</span>
                        <span className="text-muted"> · {portionText(it.quantity, it.unit)}</span>
                        {it.change_type && it.change_type !== "original" ? (
                          <span className="ml-1.5 text-2xs font-semibold text-accent" title={it.original ? `Was ${it.original.name}, ${it.original.quantity} ${it.original.unit}` : undefined}>
                            {changeCopy[it.change_type]}
                          </span>
                        ) : null}
                        <span className="ml-1.5">
                          <ConfidenceMark confidence={it.confidence} compact />
                        </span>
                      </span>
                      <span className="tnum shrink-0 text-xs text-muted group-hover:text-ink">{fmt(it.nutrients.energy_kcal)} kcal</span>
                    </button>
                  </li>
                ))}
            {!done && !items.length ? <li className="px-4 py-3 text-xs text-muted">No foods left in this meal. Add one from the menu, or skip it.</li> : null}
            {!done && removed.length ? (
              <li className="px-4 pb-2.5 pt-1 text-2xs text-faint">
                Removed today:{" "}
                {removed.map((r, i) => (
                  <button key={r.ref ?? r.id} onClick={() => onItem(r)} className="underline decoration-dotted underline-offset-2 hover:text-ink">
                    {r.name}
                    {i < removed.length - 1 ? ", " : ""}
                  </button>
                ))}
              </li>
            ) : null}
          </ul>
        ) : null}
      </article>
    </TimelineRow>
  );
}

export function LogBlock({ log, label, onDelete, onSave, onDeleteItem }: { log: FoodLog; label: string; onDelete: () => void; onSave: () => void; onDeleteItem: (id: number) => void }) {
  return (
    <TimelineRow time={log.logged_time} done>
      <article className="rounded-block border border-line bg-surface">
        <header className="flex items-center gap-2 py-2.5 pl-4 pr-2">
          <div className="min-w-0 flex-1">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <span className="truncate">{label}</span>
              <span className="rounded-full bg-ink/[0.05] px-2 py-px text-2xs font-semibold text-muted">Unplanned</span>
              {log.has_estimates ? <ConfidenceMark confidence="estimate" /> : null}
            </h3>
            <MacroLine n={log.totals} size="2xs" className="mt-0.5" />
          </div>
          <Menu>
            <MenuTrigger asChild>
              <button aria-label="More actions for this entry" className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06] hover:text-ink">
                <MoreHorizontal className="size-[18px]" />
              </button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem icon={<BookmarkPlus />} onSelect={onSave}>
                Save as a meal
              </MenuItem>
              <MenuItem icon={<Trash2 />} onSelect={onDelete} destructive>
                Delete entry
              </MenuItem>
            </MenuContent>
          </Menu>
        </header>
        <ul className="border-t border-line">
          {log.items.map((it) => (
            <li key={it.id} className="group flex items-center justify-between gap-3 py-1.5 pl-4 pr-2 text-sm">
              <span className="min-w-0 truncate">
                {it.name}
                <span className="text-muted"> · {it.is_estimate && !it.food_id && !it.recipe_id ? "your estimate" : portionText(it.quantity, it.unit)}</span>
                {it.is_estimate ? <span className="ml-1.5 text-2xs font-semibold text-warn" title="Approximate values">≈</span> : null}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="tnum text-xs text-muted">{fmt(it.nutrients.energy_kcal)} kcal</span>
                {log.items.length > 1 ? (
                  <button
                    aria-label={`Remove ${it.name}`}
                    onClick={() => onDeleteItem(it.id)}
                    className="grid size-7 place-items-center rounded-full text-faint opacity-100 transition hover:bg-over-soft hover:text-over sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </article>
    </TimelineRow>
  );
}
