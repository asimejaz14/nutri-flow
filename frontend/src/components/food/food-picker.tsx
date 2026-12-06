"use client";
import { useQuery } from "@tanstack/react-query";
import { CookingPot, ForkKnife, MagnifyingGlass, Plus, Star, ClockCounterClockwise } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Mark, Skeleton } from "@/components/ui/misc";
import { FoodIcon } from "./food-icon";
import { useDebounced } from "@/hooks/use-debounce";
import { api } from "@/lib/api";
import { kcal, PREP_LABEL } from "@/lib/format";
import { useRecentFoods, useRecipes, useTemplates } from "@/lib/queries";
import type { Food, MealTemplate, Recipe } from "@/lib/types";

export type Pick =
  | { kind: "food"; food: Food }
  | { kind: "recipe"; recipe: Recipe }
  | { kind: "template"; template: MealTemplate };

/** Global food search with keyboard navigation, recents and favourites. */
export function FoodPicker({
  onPick, includeRecipes = false, includeTemplates = false, onCreate, autoFocus = true, placeholder = "Search foods — try “daal”, “roti”, “chicken”",
}: {
  onPick: (p: Pick) => void; includeRecipes?: boolean; includeTemplates?: boolean; onCreate?: (name: string) => void; autoFocus?: boolean; placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 160);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const search = useQuery({
    queryKey: ["foods", { q: dq, picker: true }],
    queryFn: () => api<{ total: number; items: Food[] }>(`/foods?limit=25&q=${encodeURIComponent(dq)}`),
    enabled: dq.length > 0,
    placeholderData: (prev) => prev,
  });
  const favs = useQuery({ queryKey: ["foods", { favorites: true }], queryFn: () => api<{ items: Food[] }>(`/foods?favorites=true&limit=12`), enabled: dq.length === 0 });
  const recent = useRecentFoods();
  const recipes = useRecipes();
  const templates = useTemplates();

  const sections = useMemo(() => {
    const out: { title: string; icon: React.ReactNode; picks: Pick[] }[] = [];
    if (dq) {
      const lower = dq.toLowerCase();
      if (includeTemplates) {
        const t = (templates.data ?? []).filter((x) => x.name.toLowerCase().includes(lower)).slice(0, 4);
        if (t.length) out.push({ title: "Saved meals", icon: <ForkKnife size={12} />, picks: t.map((template) => ({ kind: "template", template })) });
      }
      if (includeRecipes) {
        const r = (recipes.data ?? []).filter((x) => x.name.toLowerCase().includes(lower)).slice(0, 4);
        if (r.length) out.push({ title: "Recipes", icon: <CookingPot size={12} />, picks: r.map((recipe) => ({ kind: "recipe", recipe })) });
      }
      out.push({ title: "Foods", icon: <MagnifyingGlass size={12} />, picks: (search.data?.items ?? []).map((food) => ({ kind: "food", food })) });
    } else {
      if (recent.data?.length) out.push({ title: "Recent", icon: <ClockCounterClockwise size={12} />, picks: recent.data.slice(0, 8).map((food) => ({ kind: "food", food })) });
      if (favs.data?.items.length) out.push({ title: "Favourites", icon: <Star size={12} />, picks: favs.data.items.map((food) => ({ kind: "food", food })) });
      if (includeTemplates && templates.data?.length) out.push({ title: "Saved meals", icon: <ForkKnife size={12} />, picks: templates.data.slice(0, 5).map((template) => ({ kind: "template", template })) });
      if (includeRecipes && recipes.data?.length) out.push({ title: "Recipes", icon: <CookingPot size={12} />, picks: recipes.data.slice(0, 5).map((recipe) => ({ kind: "recipe", recipe })) });
    }
    return out;
  }, [dq, search.data, favs.data, recent.data, recipes.data, templates.data, includeRecipes, includeTemplates]);

  const flat = sections.flatMap((s) => s.picks);
  const choose = (p: Pick) => {
    onPick(p);
    setQ("");
    setActive(0);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, flat.length - 1)); scrollTo(active + 1); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); scrollTo(active - 1); }
    if (e.key === "Enter" && flat[active]) { e.preventDefault(); choose(flat[active]); }
  };
  const scrollTo = (i: number) => listRef.current?.querySelector(`[data-idx="${i}"]`)?.scrollIntoView({ block: "nearest" });

  let idx = -1;
  const loading = dq && search.isFetching && !search.data;
  const empty = dq && !search.isFetching && flat.length === 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <MagnifyingGlass size={17} weight="bold" className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <input data-autofocus={autoFocus || undefined} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey}
          placeholder={placeholder} className="field-input !rounded-full pl-10 !h-12 text-[15px]" role="combobox" aria-expanded="true" aria-controls="food-results" />
        {search.isFetching && dq && <span className="absolute right-3 top-1/2 -translate-y-1/2 size-1.5 rounded-full bg-accent animate-pulse" />}
      </div>
      <div id="food-results" ref={listRef} role="listbox" className="flex flex-col gap-4">
        {loading && <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>}
        {sections.map((s) => s.picks.length ? (
          <div key={s.title}>
            <div className="label-caps flex items-center gap-1.5 mb-1.5 px-1">{s.icon}{s.title}</div>
            <div className="flex flex-col">
              {s.picks.map((p) => {
                idx += 1;
                const i = idx;
                return <PickRow key={`${p.kind}-${p.kind === "food" ? p.food.id : p.kind === "recipe" ? p.recipe.id : p.template.id}`} pick={p} active={i === active} idx={i}
                  onHover={() => setActive(i)} onClick={() => choose(p)} />;
              })}
            </div>
          </div>
        ) : null)}
        {empty && (
          <div className="py-6 px-1">
            <p className="text-[14px] text-ink-2">No food matches “{dq}”.</p>
            <p className="text-[13px] text-ink-3 mt-1">Add it to your library, or log it as an estimate.</p>
          </div>
        )}
        {onCreate && dq && (
          <button onClick={() => onCreate(dq)} className="pressable flex items-center gap-2 h-11 px-4 rounded-full border border-dashed border-line-strong text-[13px] font-semibold text-ink-2 hover:text-ink hover:border-ink">
            <Plus size={14} weight="bold" /> Create “{dq}” as a custom food
          </button>
        )}
      </div>
    </div>
  );
}

function PickRow({ pick, active, idx, onHover, onClick }: { pick: Pick; active: boolean; idx: number; onHover: () => void; onClick: () => void }) {
  let name = "", meta: React.ReactNode = null, value = "", unitNote = "";
  const icon = pick.kind === "food" ? <FoodIcon category={pick.food.category} size={38} /> : <FoodIcon kind={pick.kind === "recipe" ? "recipe" : "meal"} size={38} />;
  if (pick.kind === "food") {
    const f = pick.food;
    name = f.name;
    value = kcal(f.per100.kcal);
    unitNote = "/100g";
    meta = (
      <>
        {f.category && <span>{f.category}</span>}
        {f.preparation !== "raw" && f.preparation !== "other" && <span>· {PREP_LABEL[f.preparation]}</span>}
        {f.data_quality === "estimate" && <Mark tone="warn" className="ml-1">Estimate</Mark>}
        {!f.is_system && <Mark className="ml-1">Mine</Mark>}
      </>
    );
  } else if (pick.kind === "recipe") {
    name = pick.recipe.name;
    value = kcal(pick.recipe.per_serving.kcal);
    unitNote = "/serving";
    meta = <span>Recipe · {pick.recipe.ingredient_count} ingredients</span>;
  } else {
    name = pick.template.name;
    value = kcal(pick.template.totals.kcal);
    unitNote = "total";
    meta = <span>Saved meal · {pick.template.items.length} items</span>;
  }
  return (
    <button data-idx={idx} role="option" aria-selected={active} onMouseMove={onHover} onClick={onClick}
      className={cn("relative flex items-center gap-3 min-h-[var(--row-h)] px-2.5 py-2 rounded-[16px] text-left transition-colors duration-100", active ? "bg-surface-2" : "")}>
      <AnimatePresence>{active && <motion.span layoutId="pick-active" className="absolute right-2 top-1/2 -translate-y-1/2 size-1.5 rounded-full bg-accent" transition={{ duration: 0.12 }} />}</AnimatePresence>
      {icon}
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-semibold text-ink truncate">{name}</div>
        <div className="text-[12px] text-ink-3 flex items-center gap-1 truncate">{meta}</div>
      </div>
      <div className="text-right shrink-0 pr-3">
        <span className="num text-[14px] font-bold text-ink">{value}</span>
        <span className="text-[11px] text-ink-3 ml-1">{unitNote}</span>
      </div>
    </button>
  );
}
