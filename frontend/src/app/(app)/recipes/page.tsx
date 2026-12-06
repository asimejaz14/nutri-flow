"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, BookmarkCheck, ChefHat, Copy, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { MacroLine } from "@/components/food/macro-line";
import { RecipeEditor } from "@/components/library/recipe-editor";
import { SavedMealEditor } from "@/components/library/saved-meal-editor";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ConfidenceMark, EmptyState, PageHeader } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmt } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import { useRecipes, useSavedMeals } from "@/lib/queries";
import type { Recipe, SavedMeal } from "@/lib/types";

type Tab = "recipes" | "meals";

export default function RecipesPage() {
  const [tab, setTab] = useState<Tab>("recipes");
  const [archived, setArchived] = useState(false);
  const recipes = useRecipes(archived);
  const meals = useSavedMeals(archived);
  const [recipeEdit, setRecipeEdit] = useState<{ open: boolean; id: number | null }>({ open: false, id: null });
  const [mealEdit, setMealEdit] = useState<{ open: boolean; meal: SavedMeal | null }>({ open: false, meal: null });

  const rList = (recipes.data ?? []).filter((r) => r.is_archived === archived);
  const mList = (meals.data ?? []).filter((m) => m.is_archived === archived);

  return (
    <div className="mx-auto max-w-[1000px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader
        title="Recipes & saved meals"
        description="Recipes turn home cooking into accurate per-serving numbers. Saved meals are combinations you log often."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => (tab === "recipes" ? setRecipeEdit({ open: true, id: null }) : setMealEdit({ open: true, meal: null }))}>
            {tab === "recipes" ? "New recipe" : "New saved meal"}
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab>
          label="Library"
          value={tab}
          onChange={setTab}
          options={[
            { value: "recipes", label: "Recipes" },
            { value: "meals", label: "Saved meals" },
          ]}
        />
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Show archived
        </label>
      </div>

      {tab === "recipes" ? (
        recipes.isPending ? (
          <ListSkeleton />
        ) : rList.length ? (
          <motion.ul variants={stagger()} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2">
            {rList.map((r) => (
              <RecipeCard key={r.id} recipe={r} onOpen={() => setRecipeEdit({ open: true, id: r.id })} />
            ))}
          </motion.ul>
        ) : (
          <EmptyState icon={<ChefHat />} title={archived ? "No archived recipes" : "No recipes yet"} action={!archived ? <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setRecipeEdit({ open: true, id: null })}>Create a recipe</Button> : undefined}>
            Add the raw ingredients, how many servings it makes and, ideally, the cooked weight. NutriLoop works out every serving.
          </EmptyState>
        )
      ) : meals.isPending ? (
        <ListSkeleton />
      ) : mList.length ? (
        <motion.ul variants={stagger()} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2">
          {mList.map((m) => (
            <MealCard key={m.id} meal={m} onOpen={() => setMealEdit({ open: true, meal: m })} />
          ))}
        </motion.ul>
      ) : (
        <EmptyState icon={<BookmarkCheck />} title={archived ? "No archived meals" : "No saved meals yet"} action={!archived ? <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setMealEdit({ open: true, meal: null })}>Save a meal</Button> : undefined}>
          Build one here, or use “Save as a meal” on any journal entry.
        </EmptyState>
      )}

      <RecipeEditor id={recipeEdit.id} open={recipeEdit.open} onOpenChange={(o) => setRecipeEdit((s) => ({ ...s, open: o }))} />
      <SavedMealEditor meal={mealEdit.meal} open={mealEdit.open} onOpenChange={(o) => setMealEdit((s) => ({ ...s, open: o }))} />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
  );
}

function CardMenu({ label, archived, onDuplicate, onArchive, onDelete }: { label: string; archived: boolean; onDuplicate: () => void; onArchive: () => void; onDelete: () => void }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button aria-label={`Actions for ${label}`} className="grid size-8 place-items-center rounded-full text-muted hover:bg-ink/[0.06] hover:text-ink">
          <MoreHorizontal className="size-[18px]" />
        </button>
      </MenuTrigger>
      <MenuContent>
        <MenuItem icon={<Copy />} onSelect={onDuplicate}>
          Duplicate
        </MenuItem>
        <MenuItem icon={archived ? <ArchiveRestore /> : <Archive />} onSelect={onArchive}>
          {archived ? "Restore" : "Archive"}
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={<Trash2 />} destructive onSelect={onDelete}>
          Delete
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function RecipeCard({ recipe: r, onOpen }: { recipe: Recipe; onOpen: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const done = (msg: string) => () => {
    qc.invalidateQueries({ queryKey: ["recipes"] });
    toast(msg);
  };
  const dup = useMutation({ mutationFn: () => api.post(`/recipes/${r.id}/duplicate`), onSuccess: done("Recipe duplicated") });
  const arch = useMutation({ mutationFn: () => api.post(`/recipes/${r.id}/archive?archived=${!r.is_archived}`), onSuccess: done(r.is_archived ? "Restored" : "Archived") });
  const del = useMutation({ mutationFn: () => api.del(`/recipes/${r.id}`), onSuccess: done("Recipe deleted") });
  return (
    <motion.li variants={fadeUp} className="flex flex-col rounded-block border border-line bg-surface transition-colors hover:border-line-strong">
      <div className="flex items-start gap-2 pl-4 pr-2 pt-3">
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-1.5 text-sm font-bold">
            <span className="truncate">{r.name}</span>
            {r.has_estimates ? <ConfidenceMark confidence="estimate" /> : null}
          </span>
          <span className="tnum block text-xs text-muted">
            {fmt(r.servings)} servings · {r.ingredient_count} ingredient{r.ingredient_count === 1 ? "" : "s"} · {fmt(r.serving_weight_g)} g each
          </span>
        </button>
        <CardMenu
          label={r.name}
          archived={r.is_archived}
          onDuplicate={() => dup.mutate()}
          onArchive={() => arch.mutate()}
          onDelete={async () => {
            if (await confirm({ title: `Delete ${r.name}?`, message: "Plans and saved meals that use it keep working with its current values. Your journal is unaffected.", confirmLabel: "Delete", destructive: true })) del.mutate();
          }}
        />
      </div>
      <button onClick={onOpen} className="mt-auto px-4 pb-3 pt-2 text-left">
        <span className="tnum text-lg font-extrabold tracking-tight">{fmt(r.per_serving.energy_kcal)}</span> <span className="text-xs text-muted">kcal per serving</span>
        <MacroLine n={r.per_serving} kcal={false} size="2xs" className="ml-2" />
      </button>
    </motion.li>
  );
}

function MealCard({ meal: m, onOpen }: { meal: SavedMeal; onOpen: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const done = (msg: string) => () => {
    qc.invalidateQueries({ queryKey: ["saved-meals"] });
    toast(msg);
  };
  const dup = useMutation({ mutationFn: () => api.post(`/saved-meals/${m.id}/duplicate`), onSuccess: done("Meal duplicated") });
  const arch = useMutation({ mutationFn: () => api.post(`/saved-meals/${m.id}/archive?archived=${!m.is_archived}`), onSuccess: done(m.is_archived ? "Restored" : "Archived") });
  const del = useMutation({ mutationFn: () => api.del(`/saved-meals/${m.id}`), onSuccess: done("Meal deleted") });
  return (
    <motion.li variants={fadeUp} className="flex flex-col rounded-block border border-line bg-surface transition-colors hover:border-line-strong">
      <div className="flex items-start gap-2 pl-4 pr-2 pt-3">
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-bold">{m.name}</span>
          <span className="line-clamp-2 text-xs text-muted">{m.items.map((i) => i.name).join(", ")}</span>
        </button>
        <CardMenu
          label={m.name}
          archived={m.is_archived}
          onDuplicate={() => dup.mutate()}
          onArchive={() => arch.mutate()}
          onDelete={async () => {
            if (await confirm({ title: `Delete ${m.name}?`, message: "Your journal keeps anything already logged from it.", confirmLabel: "Delete", destructive: true })) del.mutate();
          }}
        />
      </div>
      <button onClick={onOpen} className="mt-auto px-4 pb-3 pt-2 text-left">
        <MacroLine n={m.totals} />
      </button>
    </motion.li>
  );
}
