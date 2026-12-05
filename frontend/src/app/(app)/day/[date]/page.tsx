"use client";

import { use } from "react";
import { DayView } from "@/components/day/day-view";

export default function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = use(params);
  return <DayView date={date} />;
}
