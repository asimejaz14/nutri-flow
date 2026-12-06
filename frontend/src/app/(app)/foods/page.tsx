"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Search, Star, Trash2, Wheat } from "lucide-react";

import { useState } from "react";
import { toast } from "sonner";
import { FoodFormSheet } from "@/components/food/food-form";
import { MacroLine } from "@/components/food/macro-line";
import { useFoodSearch } from "@/components/food/use-food-search";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Select } from "@/components/ui/field";
import { ConfidenceMark, EmptyState, PageHeader } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmt, fmtNutrient, NUTRIENTS } from "@/lib/format";
import { useFoodCategories } from "@/lib/queries";
import type { Food } from "@/lib/types";

type Scope = "all" | "mine" | "favorites" | "archived";
const PAGE = 40;

export default function FoodsPage() {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [cat, setCat] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const cats = useFoodCategories();
  const res = useFoodSearch(q, { scope, categoryId: cat, limit: PAGE, offset: page * PAGE });
  const [selected, setSelected] = useState<number | null>(null);
  const [form, setForm] = useState<{ open: boolean; food: Food | null }>({ open: false, food: null });
  const total = res.data?.total ?? 0;

  return (
    <div className="mx-auto max-w-[1000px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader
        title="Foods"
        description="The built-in library covers everyday Pakistani, South Asian and international foods. Add your own, or customise a built-in one — your copy replaces it in your searches."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({ open: true, food: null })}>
            New food
          </Button>
        }
      />
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-3 bg-paper/90 px-4 pb-3 pt-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
              placeholder="Search by name or another name — nihari, dahi, oats"
              aria-label="Search foods"
              className="h-10 w-full rounded-ctl border border-line-strong bg-surface pl-9 pr-3 text-sm placeholder:text-faint focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
            />
          </div>
          <Select
            aria-label="Category"
            wrapperClassName="sm:w-56"
            value={cat ?? ""}
            onChange={(e) => {
              setCat(e.target.value ? Number(e.target.value) : null);
              setPage(0);
            }}
          >
            <option value="">All categories</option>
            {cats.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Segmented<Scope>
            size="sm"
            label="Which foods"
            value={scope}
            onChange={(s) => {
              setScope(s);
              setPage(0);
            }}
            options={[
              { value: "all", label: "All" },
              { value: "mine", label: "Mine" },
              { value: "favorites", label: "Favourites" },
              { value: "archived", label: "Archived" },
            ]}
          />
          <span className="tnum text-xs text-muted">{res.data ? `${total} food${total === 1 ? "" : "s"}` : ""}</span>
        </div>
      </div>

      {res.isPending ? (
        <div className="mt-2 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : res.data?.items.length ? (
        <>
          <div className="mt-2 overflow-hidden rounded-block border border-line bg-surface">
            <div className="hidden grid-cols-[minmax(0,1fr)_repeat(4,4.5rem)] gap-2 border-b border-line px-4 py-2 text-2xs font-semibold text-muted sm:grid">
              <span>Per 100 g</span>
              <span className="text-right">kcal</span>
              <span className="text-right text-protein">Protein</span>
              <span className="text-right text-carbs">Carbs</span>
              <span className="text-right text-fat">Fat</span>
            </div>
            <ul className="divide-y divide-line">
              {res.data.items.map((f) => (
                <li key={f.id}>
                  <button onClick={() => setSelected(f.id)} className="grid w-full grid-cols-[minmax(0,1fr)] items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_repeat(4,4.5rem)]">
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold">{f.name}</span>
                        {f.is_favorite ? <Star className="size-3 shrink-0 fill-carbs text-carbs" aria-label="Favourite" /> : null}
                        <ConfidenceMark confidence={f.confidence} />
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {[f.brand, f.category, f.is_system ? null : f.derived_from_id ? "your version" : "yours"].filter(Boolean).join(" · ")}
                      </span>
                      <MacroLine n={f.per_100g} size="2xs" className="mt-0.5 sm:hidden" />
                    </span>
                    {(["energy_kcal", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                      <span key={k} className="tnum hidden text-right text-sm sm:block">
                        {fmtNutrient(k, f.per_100g[k])}
                      </span>
                    ))}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {total > PAGE ? (
            <div className="mt-4 flex items-center justify-center gap-3">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="tnum text-xs text-muted">
                {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}
              </span>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          className="mt-2"
          icon={<Wheat />}
          title={q ? `Nothing matches “${q}”` : scope === "mine" ? "You haven't added foods yet" : scope === "favorites" ? "No favourites yet" : "Nothing here"}
          action={
            <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setForm({ open: true, food: null })}>
              Add {q ? `“${q}”` : "a food"}
            </Button>
          }
        >
          {scope === "favorites" ? "Star foods you eat often to log them in one tap." : "Add it with values from a label or recipe."}
        </EmptyState>
      )}

      <FoodDetailSheet id={selected} onClose={() => setSelected(null)} onEdit={(f) => setForm({ open: true, food: f })} onOpen={setSelected} />
      <FoodFormSheet open={form.open} food={form.food} initialName={form.food ? undefined : q} onOpenChange={(o) => setForm((s) => ({ ...s, open: o }))} onSaved={(f) => setSelected(f.id)} />
    </div>
  );
}

function FoodDetailSheet({ id, onClose, onEdit, onOpen }: { id: number | null; onClose: () => void; onEdit: (f: Food) => void; onOpen: (id: number) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: f, isPending } = useQuery({ queryKey: ["food", id], queryFn: () => api.get<Food>(`/foods/${id}`), enabled: id !== null });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["foods"] });
    qc.invalidateQueries({ queryKey: ["food", id] });
  };
  const fav = useMutation({ mutationFn: (v: boolean) => api.put(`/foods/${id}/favorite?favorite=${v}`), onSuccess: refresh });
  const dup = useMutation({
    mutationFn: (customise: boolean) => api.post<Food>(`/foods/${id}/duplicate?customise=${customise}`),
    onSuccess: (n, customise) => {
      refresh();
      toast.success(customise ? "Your version is ready to edit" : "Duplicated");
      onOpen(n.id);
      onEdit(n);
    },
  });
  const archive = useMutation({ mutationFn: (v: boolean) => api.post(`/foods/${id}/archive?archived=${v}`), onSuccess: (_d, v) => { refresh(); toast(v ? "Archived — hidden from search, history kept" : "Restored"); } });
  const remove = useMutation({ mutationFn: () => api.del(`/foods/${id}`), onSuccess: () => { refresh(); toast("Food deleted"); onClose(); } });

  const def = f?.servings.find((s) => s.is_default);
  const inUse = f?.usage ? f.usage.recipes + f.usage.plans + f.usage.saved_meals : 0;

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()} title={f?.name ?? "Food"} description={f ? [f.brand, f.category, f.is_system ? "Built-in" : "Yours"].filter(Boolean).join(" · ") : undefined} size="md">
      {isPending || !f ? (
        <Skeleton className="h-60" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={f.is_favorite ? "quiet" : "secondary"} icon={<Star className={f.is_favorite ? "size-4 fill-carbs text-carbs" : "size-4"} />} onClick={() => fav.mutate(!f.is_favorite)}>
              {f.is_favorite ? "Favourite" : "Add to favourites"}
            </Button>
            {f.is_system ? (
              <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} loading={dup.isPending} onClick={() => dup.mutate(true)}>
                Customise
              </Button>
            ) : (
              <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => onEdit(f)}>
                Edit
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => dup.mutate(false)}>
              Duplicate
            </Button>
          </div>

          <table className="tnum w-full text-sm">
            <thead>
              <tr className="text-2xs text-muted">
                <th className="pb-1.5 text-left font-medium" />
                <th className="pb-1.5 text-right font-medium">Per 100 g</th>
                {def ? <th className="pb-1.5 text-right font-medium">Per {def.name} ({fmt(def.grams)} g)</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-y border-line">
              {[...NUTRIENTS, { key: "sugar_g" as const, label: "Sugar", unit: "g", color: "", short: "" }].map((n) => (
                <tr key={n.key}>
                  <td className="py-1.5 font-medium">{n.label}</td>
                  <td className="py-1.5 text-right">
                    {fmtNutrient(n.key, f.per_100g[n.key])} <span className="text-2xs text-muted">{n.unit}</span>
                  </td>
                  {def ? (
                    <td className="py-1.5 text-right">
                      {fmtNutrient(n.key, (Number(f.per_100g[n.key]) * Number(def.grams)) / 100)} <span className="text-2xs text-muted">{n.unit}</span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">Values describe</dt>
            <dd>{f.nutrition_basis.replace("_", " ")} · {f.preparation.replace("_", " ")}</dd>
            {f.servings.length ? (
              <>
                <dt className="text-muted">Servings</dt>
                <dd className="tnum">{f.servings.map((s) => `${s.name} ${fmt(s.grams)} g`).join(" · ")}</dd>
              </>
            ) : null}
            {f.aliases.length ? (
              <>
                <dt className="text-muted">Also called</dt>
                <dd>{f.aliases.join(", ")}</dd>
              </>
            ) : null}
            <dt className="text-muted">Confidence</dt>
            <dd>
              <ConfidenceMark confidence={f.confidence} always />
            </dd>
            <dt className="text-muted">Source</dt>
            <dd className="text-ink-2">
              {f.source ? (
                <>
                  {f.source.name}
                  {f.source.citation ? <span className="block text-xs text-muted">{f.source.citation}</span> : null}
                </>
              ) : (
                "Added by you"
              )}
              {f.source_note ? <span className="block text-xs text-muted">{f.source_note}</span> : null}
            </dd>
            {f.usage ? (
              <>
                <dt className="text-muted">Used in</dt>
                <dd className="text-ink-2">
                  {f.usage.log_entries} journal entr{f.usage.log_entries === 1 ? "y" : "ies"}, {f.usage.recipes} recipe{f.usage.recipes === 1 ? "" : "s"}, {f.usage.plans} plan item{f.usage.plans === 1 ? "" : "s"}, {f.usage.saved_meals} saved meal{f.usage.saved_meals === 1 ? "" : "s"}
                </dd>
              </>
            ) : null}
          </dl>

          {!f.is_system ? (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Button size="sm" variant="ghost" icon={f.is_archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} onClick={() => archive.mutate(!f.is_archived)}>
                {f.is_archived ? "Restore" : "Archive"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-over hover:bg-over-soft hover:text-over"
                icon={<Trash2 className="size-4" />}
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete ${f.name}?`,
                    message: inUse
                      ? `It's used in ${inUse} recipe, plan or saved-meal item${inUse === 1 ? "" : "s"}; those keep working with its current values. It disappears from search, and your journal keeps what was logged.`
                      : "It disappears from search. Your journal keeps the values already logged.",
                    confirmLabel: "Delete",
                    destructive: true,
                  });
                  if (ok) remove.mutate();
                }}
              >
                Delete
              </Button>
            </div>
          ) : (
            <p className="border-t border-line pt-4 text-xs text-muted">Built-in foods can&apos;t be edited directly. Customise creates your own version that replaces this one in your searches.</p>
          )}
        </div>
      )}
    </Sheet>
  );
}

