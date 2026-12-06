"use client";

import { use } from "react";
import { PlanEditor } from "@/components/plans/plan-editor";

export default function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PlanEditor id={Number(id)} />;
}
