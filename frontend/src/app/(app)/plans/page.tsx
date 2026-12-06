"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDots, CheckCircle, Plus } from "@phosphor-icons/react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState, Mark, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { WEEKDAYS_SHORT } from "@/lib/dates";
import { kcal } from "@/lib/format";
import { listItem, stagger } from "@/lib/motion";
import { errorText, qk, usePlans, useTargets } from "@/lib/queries";
import type { Plan } from "@/lib/types";

export default function PlansPage() {
  const plans = usePlans();
  const targets = useTargets();
  const router = useRouter();
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: (kind: "daily" | "weekly") => api<Plan>("/plans", { method: "POST", json: { name: kind === "daily" ? "My daily plan" : "My weekly plan", kind, days: [] } }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: qk.plans }); router.push(`/plans/${p.id}`); },
    onError: (e) => toast.error(errorText(e)),
  });
  const tgt = targets.data?.current.default?.kcal;
  return (
    <>
      <PageHeader eyebrow="Diet planner" title="Plans" actions={<>
        <Button variant="secondary" loading={create.isPending && create.variables === "weekly"} onClick={() => create.mutate("weekly")}>New weekly plan</Button>
        <Button variant="primary" loading={create.isPending && create.variables === "daily"} onClick={() => create.mutate("daily")}><Plus size={15} weight="bold" />New daily plan</Button>
      </>}>
        <p className="text-[13px] text-ink-3 mt-3 max-w-[70ch]">Plans are templates. Each day, NutriLoop makes a working copy you can swap, replace and adjust — your plan itself is never changed by what happens on a given day.</p>
      </PageHeader>
      <Page>
        {plans.isLoading ? <Skeleton className="h-40 rounded-[var(--radius-lg)]" /> : !plans.data?.length ? (
          <div className="card px-5"><EmptyState icon={<CalendarDots size={20} />} title="No plans yet" body="A daily plan repeats every day. A weekly plan lets each weekday differ — handy for gym vs rest days."
            action={<Button size="sm" variant="primary" onClick={() => create.mutate("daily")}>Create a daily plan</Button>} /></div>
        ) : (
          <motion.ul variants={stagger(0.04)} initial="hidden" animate="show" className="grid gap-3">
            {plans.data.map((p) => {
              const kcals = p.days.map((d) => d.totals.kcal);
              const avg = kcals.length ? kcals.reduce((a, b) => a + b, 0) / kcals.length : 0;
              return (
                <motion.li variants={listItem} key={p.id}>
                  <Link href={`/plans/${p.id}`} className={cn("group card p-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] items-center transition-shadow hover:shadow-[var(--shadow-2)]", p.is_active && "ring-2 ring-accent")}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="display text-[22px] font-medium tracking-[-0.03em] group-hover:underline underline-offset-4 decoration-line-strong">{p.name}</h2>
                        {p.is_active && <Mark tone="accent"><CheckCircle size={11} weight="fill" />Active</Mark>}
                        <Mark>{p.kind === "daily" ? "Every day" : "Weekly"}</Mark>
                      </div>
                      {p.description && <p className="text-[13px] text-ink-3 mt-1">{p.description}</p>}
                      {p.kind === "weekly" && (
                        <div className="flex gap-1 mt-3">
                          {WEEKDAYS_SHORT.map((d, i) => {
                            const day = p.days.find((x) => x.weekday === i);
                            return <span key={d} className={cn("num text-[11px] font-bold w-10 h-8 grid place-items-center rounded-full", day?.meal_count ? "bg-ink text-on-ink" : "border border-dashed border-line-strong text-ink-3")}>{d}</span>;
                          })}
                        </div>
                      )}
                    </div>
                    <div className="flex md:flex-col items-baseline md:items-end gap-2">
                      <span className="display text-[40px] font-extralight leading-none tracking-[-0.05em]">{kcal(avg)}<span className="text-[12px] font-bold text-ink-3 ml-1.5 tracking-normal">kcal{p.kind === "weekly" ? " avg" : ""}</span></span>
                      {tgt && avg > 0 && <span className="num text-[12px] text-ink-3">{avg > tgt ? "+" : "−"}{kcal(Math.abs(avg - tgt))} vs target</span>}
                    </div>
                  </Link>
                </motion.li>
              );
            })}
          </motion.ul>
        )}
      </Page>
    </>
  );
}
