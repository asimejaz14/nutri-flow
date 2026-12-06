"use client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Carrot, MagnifyingGlass, Plus, Star } from "@phosphor-icons/react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { MacroSplit } from "@/components/charts/macro-bar";
import { FoodIcon } from "@/components/food/food-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState, Mark, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useDebounced } from "@/hooks/use-debounce";
import { api } from "@/lib/api";
import { grams, kcal, PREP_LABEL } from "@/lib/format";
import { errorText, useFoodCategories } from "@/lib/queries";
import type { Food } from "@/lib/types";

const PAGE = 40;

export default function FoodsPage() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 200);
  const [scope, setScope] = useState<"all" | "mine" | "favorites">("all");
  const [cat, setCat] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const cats = useFoodCategories();
  const qc = useQueryClient();
  const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
  if (dq) params.set("q", dq);
  if (cat) params.set("category_id", String(cat));
  if (scope === "mine") params.set("scope", "mine");
  if (scope === "favorites") params.set("favorites", "true");
  const foods = useQuery({ queryKey: ["foods", "library", params.toString()], queryFn: () => api<{ total: number; items: Food[] }>(`/foods?${params}`), placeholderData: keepPreviousData });
  const fav = useMutation({
    mutationFn: (f: Food) => api(`/foods/${f.id}/pref`, { method: "PUT", json: { is_favorite: !f.favorite } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["foods"] }),
    onError: (e) => toast.error(errorText(e)),
  });
  const total = foods.data?.total ?? 0;

  return (
    <>
      <PageHeader eyebrow="Food library" title="Foods" actions={<Link href="/foods/new"><Button variant="primary"><Plus size={15} weight="bold" />New food</Button></Link>}>
        <div className="mt-6 flex flex-col md:flex-row gap-3 md:items-center">
          <div className="relative flex-1 max-w-[520px]">
            <MagnifyingGlass size={17} weight="bold" className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search by name or alias (e.g. chawal, anda, daal)" className="field-input !rounded-full pl-10 !h-12 !bg-surface shadow-[var(--shadow-1)]" />
          </div>
          <Segmented value={scope} onChange={(v) => { setScope(v); setPage(0); }} options={[
            { value: "all", label: "All" }, { value: "mine", label: "My foods" }, { value: "favorites", label: <><Star size={13} />Favourites</> },
          ]} />
        </div>
        <div className="mt-4 flex gap-1.5 overflow-x-auto scrollbar-none -mx-5 px-5 md:mx-0 md:px-0 md:flex-wrap">
          <Chip active={cat === null} onClick={() => { setCat(null); setPage(0); }}>All categories</Chip>
          {cats.data?.filter((c) => c.food_count > 0 || !c.is_system).map((c) => (
            <Chip key={c.id} active={cat === c.id} onClick={() => { setCat(c.id); setPage(0); }}>{c.name} <span className="num text-ink-3">{c.food_count}</span></Chip>
          ))}
        </div>
      </PageHeader>
      <Page>
        <div className="card overflow-hidden">
          <div className="hidden md:grid grid-cols-[minmax(0,1fr)_96px_72px_72px_72px_120px_40px] gap-4 px-5 h-12 items-center border-b border-line label-caps">
            <span>Food</span><span className="text-right">kcal/100g</span><span className="text-right">Protein</span><span className="text-right">Carbs</span><span className="text-right">Fat</span><span>Split</span><span />
          </div>
          {foods.isLoading ? (
            <div className="p-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
          ) : !foods.data?.items.length ? (
            <div className="px-5"><EmptyState icon={<Carrot size={20} />} title={dq ? `No foods match “${dq}”` : scope === "mine" ? "You haven't added any foods yet" : "No foods here"}
              body={scope === "mine" ? "Custom foods you create or edit appear here. Seed foods are always available under All." : "Try another spelling, or add it as a custom food."}
              action={<Link href={`/foods/new${dq ? `?name=${encodeURIComponent(dq)}` : ""}`}><Button size="sm" variant="secondary"><Plus size={14} />Create food</Button></Link>} /></div>
          ) : (
            <motion.ul key={params.toString()} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>
              {foods.data.items.map((f) => (
                <li key={f.id} className="group border-b border-line last:border-0">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_40px] md:grid-cols-[minmax(0,1fr)_96px_72px_72px_72px_120px_40px] gap-4 px-5 min-h-[var(--row-h)] items-center hover:bg-surface-2/70 transition-colors">
                    <Link href={`/foods/${f.id}`} className="min-w-0 py-2.5 flex items-center gap-3">
                      <FoodIcon category={f.category} size={40} />
                      <span className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[14px] font-semibold text-ink truncate group-hover:underline underline-offset-4 decoration-line-strong">{f.name}</span>
                        {f.data_quality === "estimate" && <Mark tone="warn">Estimate</Mark>}
                        {!f.is_system && <Mark>{f.is_override ? "Edited" : "Mine"}</Mark>}
                      </div>
                      <div className="text-[12px] text-ink-3 truncate">{[f.category, f.preparation !== "other" ? PREP_LABEL[f.preparation] : null, f.nutrient_basis === "cooked" ? "cooked weight" : f.nutrient_basis === "raw" ? "raw weight" : null].filter(Boolean).join(" · ")}</div>
                      </span>
                    </Link>
                    <span className="num text-[14px] font-bold text-right">{kcal(f.per100.kcal)}<span className="md:hidden text-[11px] text-ink-3"> kcal</span></span>
                    <span className="hidden md:block num text-[13px] text-right text-ink-2">{grams(f.per100.protein_g)}</span>
                    <span className="hidden md:block num text-[13px] text-right text-ink-2">{grams(f.per100.carbs_g)}</span>
                    <span className="hidden md:block num text-[13px] text-right text-ink-2">{grams(f.per100.fat_g)}</span>
                    <MacroSplit className="hidden md:flex" protein={f.per100.protein_g} carbs={f.per100.carbs_g} fat={f.per100.fat_g} />
                    <button aria-label={f.favorite ? "Remove from favourites" : "Add to favourites"} aria-pressed={f.favorite} onClick={() => fav.mutate(f)}
                      className={cn("pressable size-8 grid place-items-center rounded-full", f.favorite ? "text-accent-text" : "text-ink-3 md:opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-ink")}>
                      <Star size={16} weight={f.favorite ? "fill" : "regular"} />
                    </button>
                  </div>
                </li>
              ))}
            </motion.ul>
          )}
        </div>
        {total > PAGE && (
          <div className="flex items-center justify-between mt-4 text-[13px] text-ink-3">
            <span className="num">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Page>
    </>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className={cn("pressable h-9 px-4 rounded-full text-[13px] font-semibold whitespace-nowrap inline-flex items-center gap-1.5", active ? "bg-ink text-on-ink [&_.num]:text-on-ink/55" : "text-ink-2 hover:text-ink bg-surface shadow-[var(--shadow-1)]")}>
      {children}
    </button>
  );
}
