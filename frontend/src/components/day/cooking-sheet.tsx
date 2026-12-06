"use client";
import { CookingPot, ListChecks, UsersThree } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { FoodIcon } from "@/components/food/food-icon";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { hhmm } from "@/lib/dates";
import { grams, portion } from "@/lib/format";
import { useCooking } from "@/lib/queries";

/** Kitchen view: how much to cook for everyone eating each meal. Your portion is the only one that's logged. */
export function CookingSheet({ date, open, onClose }: { date: string; open: boolean; onClose: () => void }) {
  const q = useCooking(date, open);
  const [tab, setTab] = useState<"meals" | "list">("meals");
  const c = q.data;
  return (
    <Sheet open={open} onClose={onClose} width={620} title="How much to cook"
      description="Your planned portions plus everyone eating with you. Only your portion counts towards your targets.">
      {!c ? <Skeleton className="h-60" /> : !c.members.length ? (
        <EmptyState icon={<UsersThree size={22} weight="duotone" />} title="It's just you"
          body="Add household members in Settings and NutriLoop will scale every planned meal for them."
          action={<Link href="/settings#household" onClick={onClose} className="text-[13px] font-bold underline underline-offset-4">Set up household</Link>} />
      ) : !c.meals.length ? (
        <EmptyState icon={<CookingPot size={22} weight="duotone" />} title="Nothing planned to cook" body="No planned meals left for this day." />
      ) : (
        <div className="flex flex-col gap-5">
          <Segmented value={tab} onChange={setTab} className="w-full" options={[
            { value: "meals", label: <><CookingPot size={14} weight="bold" />By meal</> }, { value: "list", label: <><ListChecks size={14} weight="bold" />Whole day</> },
          ]} />
          {tab === "meals" ? c.meals.map((m) => {
            const others = m.eaters.filter((e) => e.id != null);
            return (
              <section key={m.meal_id} className="rounded-[var(--radius-lg)] ring-1 ring-line overflow-hidden">
                <header className="flex items-center justify-between gap-3 px-4 py-3 bg-surface-2">
                  <div>
                    <div className="display text-[18px] font-medium tracking-[-0.02em]">{m.name}{m.scheduled_time && <span className="text-ink-3 font-light text-[14px] ml-2">{hhmm(m.scheduled_time)}</span>}</div>
                    <div className="text-[12px] text-ink-3">{others.length ? `You + ${others.map((e) => e.name).join(", ")}` : "Just you"} · {m.status === "eaten" ? "already eaten" : "planned"}</div>
                  </div>
                  <span className="h-8 px-3 rounded-full bg-ink text-on-ink text-[12px] font-bold num inline-flex items-center">×{m.people_factor.toFixed(2).replace(/\.?0+$/, "")}</span>
                </header>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-left text-ink-3 text-[11.5px] font-bold">
                        <th className="px-4 py-2 font-bold">Item</th>
                        <th className="px-2 py-2 font-bold text-right">You</th>
                        {others.map((e) => <th key={e.id} className="px-2 py-2 font-bold text-right">{e.name}</th>)}
                        <th className="px-4 py-2 font-bold text-right text-ink">Cook</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.items.map((it, i) => (
                        <tr key={i} className="border-t border-line">
                          <td className="px-4 py-2.5"><span className="flex items-center gap-2.5"><FoodIcon category={it.category} kind={it.kind} size={30} /><span className="font-semibold">{it.name}</span></span></td>
                          <td className="px-2 py-2.5 text-right num text-ink-2 whitespace-nowrap">{portion(it.you, it.unit)}</td>
                          {others.map((e) => <td key={e.id} className="px-2 py-2.5 text-right num text-ink-2 whitespace-nowrap">{portion(it.members.find((x) => x.id === e.id)?.quantity ?? 0, it.unit)}</td>)}
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <span className="num font-bold">{portion(it.total, it.unit)}</span>
                            {it.total_grams != null && !["g", "ml"].includes(it.unit) && <span className="block num text-[11px] text-ink-3">≈ {grams(it.total_grams, 0)} g</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          }) : (
            <ul className="flex flex-col">
              {c.shopping.map((s, i) => (
                <li key={i} className="flex items-center gap-3 py-3 border-b border-line last:border-0">
                  <FoodIcon category={s.category} kind={s.kind} size={36} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-semibold truncate">{s.name}</div>
                    <div className="text-[12px] text-ink-3 truncate">{Array.from(new Set(s.meals)).join(" · ")}</div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[14px] font-bold">{portion(s.total, s.unit)}</div>
                    {s.total_grams != null && !["g", "ml"].includes(s.unit) && <div className="num text-[11px] text-ink-3">≈ {grams(s.total_grams, 0)} g</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12px] text-ink-3 leading-relaxed">
            Quantities for others are your portion × their portion size ({c.members.filter((m) => m.is_active).map((m) => `${m.name} ${Math.round(m.portion_factor * 100)}%`).join(", ")}), rounded for the kitchen. Weights are for the food as planned (raw or cooked).
          </p>
        </div>
      )}
    </Sheet>
  );
}
