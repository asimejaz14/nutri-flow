"use client";

import { DayView } from "@/components/day/day-view";
import { todayISO } from "@/lib/format";

export default function TodayPage() {
  return <DayView date={todayISO()} />;
}
