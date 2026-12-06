"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, CalendarDays, CheckCircle2, Copy, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import { qk, usePlans } from "@/lib/queries";
import type { Plan } from "@/lib/types";

export default function PlansPage() {
  return (
    <Suspense>
      <Plans />
    </Suspense>
  );
}

function Plans() {
  const params = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);
  const plans = usePlans(showArchived);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (params.get("new")) setCreating(true);
  }, [params]);
  const list = (plans.data ?? []).filter((p) => p.is_archived === showArchived);

  return (
    <div className="mx-auto max-w-[960px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader
        title="Diet plans"
        description="A plan is your default day. Each day you can still swap, replace or skip meals without touching the plan itself."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            New plan
          </Button>
        }
      />
      <Segmented
        label="Show"
        size="sm"
        value={showArchived ? "archived" : "current"}
        onChange={(v) => setShowArchived(v === "archived")}
        options={[
          { value: "current", label: "Current" },
          { value: "archived", label: "Archived" },
        ]}
        className="mb-4"
      />
      {plans.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : list.length ? (
        <motion.ul variants={stagger()} initial="hidden" animate="show" className="flex flex-col gap-3">
          {list.map((p) => (
            <PlanRow key={p.id} plan={p} />
          ))}
        </motion.ul>
      ) : (
        <EmptyState
          icon={<CalendarDays />}
          title={showArchived ? "No archived plans" : "No plans yet"}
          action={
            !showArchived ? (
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
                Create your first plan
              </Button>
            ) : undefined
          }
        >
          {showArchived ? "Plans you archive stay here with their history." : "Start from every-day meals, a week of different days, or separate gym and rest days."}
        </EmptyState>
      )}
      <NewPlanSheet open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function PlanRow({ plan }: { plan: Plan }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const router = useRouter();
  const done = (msg: string) => () => {
    qc.invalidateQueries({ queryKey: qk.plans });
    qc.invalidateQueries({ queryKey: ["day"] });
    toast.success(msg);
  };
  const activate = useMutation({ mutationFn: () => api.post(`/plans/${plan.id}/activate`), onSuccess: done(`${plan.name} is now your active plan`) });
  const duplicate = useMutation({ mutationFn: () => api.post<Plan>(`/plans/${plan.id}/duplicate`), onSuccess: (p) => { done("Plan duplicated")(); router.push(`/plans/${p.id}`); } });
  const archive = useMutation({ mutationFn: (a: boolean) => api.patch(`/plans/${plan.id}`, { is_archived: a }), onSuccess: done(plan.is_archived ? "Plan restored" : "Plan archived") });
  const remove = useMutation({ mutationFn: () => api.del(`/plans/${plan.id}`), onSuccess: done("Plan deleted") });
  const avg = plan.days.length ? plan.days.reduce((s, d) => s + d.totals.energy_kcal, 0) / plan.days.length : 0;

  return (
    <motion.li variants={fadeUp} className={cn("group relative rounded-block border bg-surface transition-colors hover:border-line-strong", plan.is_active ? "border-accent-line" : "border-line")}>
      <Link href={`/plans/${plan.id}`} className="flex flex-col gap-2 px-5 py-4 pr-14">
        <span className="flex items-center gap-2">
          <span className="text-base font-bold">{plan.name}</span>
          {plan.is_active ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-px text-2xs font-semibold text-accent">
              <CheckCircle2 className="size-3" /> Active
            </span>
          ) : null}
        </span>
        {plan.description ? <span className="text-sm text-muted">{plan.description}</span> : null}
        <span className="flex flex-wrap gap-1.5">
          {plan.days.map((d) => (
            <span key={d.id} className="tnum rounded-[7px] bg-ink/[0.045] px-2 py-0.5 text-2xs text-ink-2">
              {d.name} · {fmt(d.totals.energy_kcal)} kcal
            </span>
          ))}
        </span>
        <span className="text-2xs text-muted">
          {plan.days.length} day{plan.days.length === 1 ? "" : "s"} · averages {fmt(avg)} kcal
        </span>
      </Link>
      <div className="absolute right-3 top-3">
        <Menu>
          <MenuTrigger asChild>
            <button aria-label={`Actions for ${plan.name}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-ink/[0.06] hover:text-ink">
              <MoreHorizontal className="size-[18px]" />
            </button>
          </MenuTrigger>
          <MenuContent>
            {!plan.is_active && !plan.is_archived ? (
              <MenuItem icon={<CheckCircle2 />} onSelect={() => activate.mutate()}>
                Make active
              </MenuItem>
            ) : null}
            <MenuItem icon={<Copy />} onSelect={() => duplicate.mutate()}>
              Duplicate
            </MenuItem>
            <MenuItem icon={<Archive />} onSelect={() => archive.mutate(!plan.is_archived)}>
              {plan.is_archived ? "Restore" : "Archive"}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 />}
              destructive
              onSelect={async () => {
                const ok = await confirm({
                  title: `Delete “${plan.name}”?`,
                  message: "The plan and its meals are deleted. Your journal and past days are not affected.",
                  confirmLabel: "Delete plan",
                  destructive: true,
                });
                if (ok) remove.mutate();
              }}
            >
              Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </motion.li>
  );
}

const LAYOUTS = [
  { value: "daily", label: "Every day", body: "The same meals each day. Simplest place to start." },
  { value: "gym_rest", label: "Gym & rest", body: "Two days that follow your training schedule." },
  { value: "weekly", label: "Weekly", body: "Seven days, one for each weekday." },
] as const;

function NewPlanSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState("");
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]["value"]>("gym_rest");
  const router = useRouter();
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () => api.post<Plan>("/plans", { name: name.trim() || "My plan", layout }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: qk.plans });
      qc.invalidateQueries({ queryKey: ["day"] });
      onOpenChange(false);
      router.push(`/plans/${p.id}`);
    },
  });
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="New plan"
      size="md"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" loading={create.isPending} onClick={() => create.mutate()}>
            Create plan
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lean bulk, Ramadan plan" />
        </Field>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-ink-2">Structure</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {LAYOUTS.map((l) => (
              <button
                key={l.value}
                type="button"
                aria-pressed={layout === l.value}
                onClick={() => setLayout(l.value)}
                className={cn(
                  "rounded-block border p-3.5 text-left transition-colors",
                  layout === l.value ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
                )}
              >
                <span className="block text-sm font-bold">{l.label}</span>
                <span className="mt-1 block text-xs text-muted">{l.body}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-2xs text-muted">Each day starts with your meal slots (breakfast, lunch, snack, dinner). You can add, rename or remove them.</p>
        </fieldset>
      </div>
    </Sheet>
  );
}
