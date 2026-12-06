"use client";
import { ArrowUpRight, CookingPot, ForkKnife, Plus } from "@phosphor-icons/react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Page, PageHeader } from "@/components/app/shell";
import { FoodIcon } from "@/components/food/food-icon";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { grams, kcal } from "@/lib/format";
import { listItem, stagger } from "@/lib/motion";
import { useRecipes, useTemplates } from "@/lib/queries";
import type { Nutrients } from "@/lib/types";
import { MacroName } from "@/components/charts/macro-bar";

export default function RecipesPage() {
  const [tab, setTab] = useState<"recipes" | "meals">("recipes");
  const recipes = useRecipes();
  const templates = useTemplates();
  return (
    <>
      <PageHeader eyebrow="Build once, reuse forever" title="Recipes & meals"
        subtitle={tab === "recipes" ? "Home-cooked dishes with yield and servings — nutrition per serving and per 100 g is worked out for you." : "Combinations you eat often. Log them in one tap or drop them into a plan."}
        actions={<Link href={tab === "recipes" ? "/recipes/new" : "/meals/new"}><Button variant="primary"><Plus size={15} weight="bold" />{tab === "recipes" ? "New recipe" : "New saved meal"}</Button></Link>}>
        <Segmented className="mt-6" value={tab} onChange={setTab} options={[{ value: "recipes", label: <><CookingPot size={14} weight="bold" />Recipes</> }, { value: "meals", label: <><ForkKnife size={14} weight="bold" />Saved meals</> }]} />
      </PageHeader>
      <Page>
        {tab === "recipes" ? (
          recipes.isLoading ? <GridSkeleton /> : !recipes.data?.length ? (
            <div className="card px-6"><EmptyState icon={<CookingPot size={22} weight="duotone" />} title="No recipes yet" body="Turn your home cooking into accurate numbers: add ingredients, servings and (ideally) the cooked weight."
              action={<Link href="/recipes/new"><Button size="sm" variant="primary">Create a recipe</Button></Link>} /></div>
          ) : (
            <motion.ul variants={stagger(0.035)} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {recipes.data.map((r) => (
                <Tile key={r.id} href={`/recipes/${r.id}`} kind="recipe" title={r.name} n={r.per_serving} unit="per serving"
                  meta={`${r.ingredient_count} ingredients · ${r.servings} servings${r.cooked_weight_g ? ` · ${Math.round(r.cooked_weight_g)} g` : ""}`} />
              ))}
            </motion.ul>
          )
        ) : templates.isLoading ? <GridSkeleton /> : !templates.data?.length ? (
          <div className="card px-6"><EmptyState icon={<ForkKnife size={22} weight="duotone" />} title="No saved meals yet" body="Save meals you repeat — they're one tap away when logging and planning."
            action={<Link href="/meals/new"><Button size="sm" variant="primary">Create a saved meal</Button></Link>} /></div>
        ) : (
          <motion.ul variants={stagger(0.035)} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {templates.data.map((t) => (
              <Tile key={t.id} href={`/meals/${t.id}`} kind="meal" title={t.name} n={t.totals} unit="total" meta={t.items.map((i) => i.name.split(",")[0]).join(" · ")} />
            ))}
          </motion.ul>
        )}
      </Page>
    </>
  );
}

function Tile({ href, kind, title, n, unit, meta }: { href: string; kind: "recipe" | "meal"; title: string; n: Nutrients; unit: string; meta: string }) {
  const tot = n.protein_g * 4 + n.carbs_g * 4 + n.fat_g * 9 || 1;
  return (
    <motion.li variants={listItem}>
      <Link href={href} className="group card p-5 flex flex-col gap-5 h-full transition-shadow duration-200 hover:shadow-[var(--shadow-2)]">
        <div className="flex items-start justify-between">
          <FoodIcon kind={kind} size={48} />
          <span className="size-9 rounded-full bg-surface-2 grid place-items-center text-ink-3 transition-all duration-200 group-hover:bg-ink group-hover:text-on-ink group-hover:rotate-45">
            <ArrowUpRight size={15} weight="bold" />
          </span>
        </div>
        <div className="min-w-0">
          <h3 className="display text-[21px] font-medium tracking-[-0.03em] leading-tight line-clamp-2">{title}</h3>
          <p className="text-[12.5px] text-ink-3 mt-1 truncate">{meta}</p>
        </div>
        <div className="mt-auto flex items-end justify-between gap-3">
          <div>
            <span className="display text-[34px] font-extralight leading-none tracking-[-0.05em]">{kcal(n.kcal)}</span>
            <span className="text-[11.5px] font-bold text-ink-3 ml-1.5">kcal {unit}</span>
          </div>
          <div className="flex gap-1">
            {([["protein_g", n.protein_g, "var(--protein-tint)"], ["carbs_g", n.carbs_g, "var(--carbs-tint)"], ["fat_g", n.fat_g, "var(--fat-tint)"]] as const).map(([k, v, bg]) => (
              <span key={k} className="h-7 px-2.5 rounded-full text-[11.5px] font-bold num inline-flex items-center gap-1" style={{ background: bg }}>{grams(v, 0)}g <MacroName k={k} className="font-semibold" /></span>
            ))}
          </div>
        </div>
        <div className="flex h-1.5 rounded-full overflow-hidden bg-surface-3" aria-hidden>
          <div style={{ width: `${(n.protein_g * 400) / tot}%`, background: "var(--protein)" }} />
          <div style={{ width: `${(n.carbs_g * 400) / tot}%`, background: "var(--carbs)" }} />
          <div style={{ width: `${(n.fat_g * 900) / tot}%`, background: "var(--fat)" }} />
        </div>
      </Link>
    </motion.li>
  );
}

function GridSkeleton() {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-60 !rounded-[var(--radius-lg)]" />)}</div>;
}
