"use client";

import { Dumbbell } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/format";
import type { ScheduleDay } from "@/lib/types";

export function ScheduleEditor({ value, onChange }: { value: ScheduleDay[]; onChange: (v: ScheduleDay[]) => void }) {
  return (
    <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Training days">
      {value.map((d) => {
        const gym = d.day_type === "gym";
        return (
          <motion.button
            key={d.weekday}
            type="button"
            whileTap={{ scale: 0.94 }}
            aria-pressed={gym}
            aria-label={`${WEEKDAYS[d.weekday]}: ${gym ? "gym" : "rest"} day`}
            onClick={() => onChange(value.map((x) => (x.weekday === d.weekday ? { ...x, day_type: gym ? "rest" : "gym" } : x)))}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-block border py-3 text-xs font-semibold transition-colors",
              gym ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-muted hover:border-line-strong",
            )}
          >
            {WEEKDAYS_SHORT[d.weekday]}
            <Dumbbell className={cn("size-4", !gym && "opacity-30")} />
          </motion.button>
        );
      })}
    </div>
  );
}
