"use client";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { addDays, niceDate } from "@/lib/dates";

export function DayNav({ date, today, onChange }: { date: string; today: string; onChange: (d: string) => void }) {
  return (
    <div className="flex items-center gap-1 p-1 rounded-full bg-surface shadow-[var(--shadow-1)]">
      <button aria-label="Previous day" onClick={() => onChange(addDays(date, -1))} className="pressable size-8 grid place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink">
        <CaretLeft size={15} weight="bold" />
      </button>
      <label className="relative">
        <span className="pressable inline-flex h-8 items-center px-3 rounded-full text-[13px] font-bold hover:bg-surface-2 min-w-[104px] justify-center">{niceDate(date, today)}</span>
        <input type="date" aria-label="Choose date" value={date} onChange={(e) => e.target.value && onChange(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
      <button aria-label="Next day" onClick={() => onChange(addDays(date, 1))} className="pressable size-8 grid place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink">
        <CaretRight size={15} weight="bold" />
      </button>
      {date !== today && (
        <button onClick={() => onChange(today)} className="pressable h-8 px-3 rounded-full text-[12.5px] font-bold bg-ink text-on-ink">Today</button>
      )}
    </div>
  );
}
