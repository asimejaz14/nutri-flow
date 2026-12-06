"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, Trash } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { MacroBar } from "@/components/charts/macro-bar";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { api } from "@/lib/api";
import { grams, kcal, MACROS, scaleN } from "@/lib/format";
import { errorText, qk } from "@/lib/queries";
import type { Recipe } from "@/lib/types";
import { fromItem, ItemsEditor, itemsValid, toPayload, totalOf, type EditorItem } from "./items-editor";

/** Create/edit a recipe. Totals recalculate live as ingredients change; the server recomputes authoritatively on save. */
export function RecipeEditor({ recipe }: { recipe?: Recipe }) {
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [name, setName] = useState(recipe?.name ?? "");
  const [desc, setDesc] = useState(recipe?.description ?? "");
  const [instructions, setInstructions] = useState(recipe?.instructions ?? "");
  const [servings, setServings] = useState(String(recipe?.servings ?? 4));
  const [cooked, setCooked] = useState(recipe?.cooked_weight_g ? String(recipe.cooked_weight_g) : "");
  const [items, setItems] = useState<EditorItem[]>([]);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (recipe?.ingredients) setItems(recipe.ingredients.map((i) => fromItem({ ...i, kind: "food", recipe_id: null } as never)));
  }, [recipe]);

  const totals = useMemo(() => totalOf(items), [items]);
  const rawWeight = items.reduce((s, it) => s + (it.food && typeof it.quantity === "number" ? (it.unit === "g" ? it.quantity : 0) : 0), 0);
  const nServ = Number(servings) || 1;
  const yieldW = Number(cooked) || null;
  const perServing = scaleN(totals, 1 / nServ);

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: desc || null, instructions: instructions || null, servings: nServ, cooked_weight_g: yieldW, ingredients: toPayload(items) };
      return recipe ? api<Recipe>(`/recipes/${recipe.id}`, { method: "PUT", json: body }) : api<Recipe>("/recipes", { method: "POST", json: body });
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: qk.recipes });
      qc.setQueryData(qk.recipe(r.id), r);
      toast.success(recipe ? "Recipe saved" : "Recipe created", recipe ? { description: "Past journal entries keep their original values." } : undefined);
      if (!recipe) router.replace(`/recipes/${r.id}`);
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const dup = useMutation({ mutationFn: () => api<Recipe>(`/recipes/${recipe!.id}/duplicate`, { method: "POST" }), onSuccess: (r) => { qc.invalidateQueries({ queryKey: qk.recipes }); router.push(`/recipes/${r.id}`); } });
  const del = useMutation({
    mutationFn: () => api<{ result: string }>(`/recipes/${recipe!.id}`, { method: "DELETE" }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: qk.recipes }); toast.success(r.result === "archived" ? "Archived — it's used in a plan or saved meal" : "Recipe deleted"); router.push("/recipes"); },
  });
  const valid = name.trim() && items.length > 0 && itemsValid(items) && nServ > 0;
  const submit = () => { setTried(true); if (valid) save.mutate(); else toast.error(!name.trim() ? "Give the recipe a name" : !items.length ? "Add at least one ingredient" : "Check ingredient quantities"); };

  return (
    <>
      <PageHeader eyebrow={<Link href="/recipes" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} />Recipes</Link>}
        title={recipe ? recipe.name : "New recipe"}
        actions={<>
          {recipe && <Button variant="ghost" size="icon" aria-label="Duplicate" onClick={() => dup.mutate()}><Copy size={16} /></Button>}
          {recipe && <Button variant="ghost" size="icon" aria-label="Delete" onClick={async () => (await confirm({ title: "Delete recipe?", body: "Journal entries keep their logged values. If a plan or saved meal uses it, it will be archived instead.", confirmLabel: "Delete", danger: true })) && del.mutate()}><Trash size={16} /></Button>}
          <Button variant="primary" loading={save.isPending} onClick={submit}>{recipe ? "Save recipe" : "Create recipe"}</Button>
        </>} />
      <Page>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
          <div className="flex flex-col gap-6 min-w-0">
            <section className="card p-5 md:p-6 grid sm:grid-cols-2 gap-4">
              <Field label="Name" className="sm:col-span-2" error={tried && !name.trim() ? "Required" : null}><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ammi's chicken karahi" invalid={tried && !name.trim()} /></Field>
              <Field label="Servings" hint="How many portions the whole pot makes."><Input inputMode="decimal" type="number" min={0.25} step="0.5" value={servings} onChange={(e) => setServings(e.target.value)} /></Field>
              <Field label="Cooked weight" optional hint="Weigh the finished dish to log it accurately by grams."><Input inputMode="decimal" type="number" suffix="g" value={cooked} onChange={(e) => setCooked(e.target.value)} /></Field>
              <Field label="Description" optional className="sm:col-span-2"><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
            </section>
            <section className="card p-5 md:p-6">
              <h2 className="text-[14px] font-semibold mb-1">Ingredients</h2>
              <p className="text-[12px] text-ink-3 mb-3">Use raw weights for raw ingredients (e.g. dry rice, raw chicken) so the maths stays honest.</p>
              <ItemsEditor items={items} onChange={setItems} allowRecipes={false} addLabel="Add ingredient" />
            </section>
            <section className="card p-5 md:p-6">
              <Field label="Method" optional><Textarea rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Optional cooking notes" /></Field>
            </section>
          </div>
          <aside className="card p-5 flex flex-col gap-4 lg:sticky lg:top-24">
            <div>
              <div className="label-caps">Per serving</div>
              <div className="num text-[36px] tracking-[-0.04em] leading-none mt-2">{kcal(perServing.kcal)}<span className="text-[13px] text-ink-3 ml-1.5 tracking-normal">kcal</span></div>
            </div>
            {MACROS.slice(0, 3).map((m) => <MacroBar key={m.key} compact label={m.label} color={m.color} consumed={perServing[m.key]} target={null} />)}
            <dl className="text-[13px] border-t border-line pt-3 flex flex-col gap-1.5">
              <div className="flex justify-between"><dt className="text-ink-3">Whole recipe</dt><dd className="num">{kcal(totals.kcal)} kcal</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">Raw ingredients (g units)</dt><dd className="num">{grams(rawWeight, 0)} g</dd></div>
              {yieldW ? <>
                <div className="flex justify-between"><dt className="text-ink-3">Per 100 g cooked</dt><dd className="num">{kcal((totals.kcal / yieldW) * 100)} kcal</dd></div>
                <div className="flex justify-between"><dt className="text-ink-3">Serving weight</dt><dd className="num">{grams(yieldW / nServ, 0)} g</dd></div>
              </> : <p className="text-[12px] text-ink-3 leading-relaxed">Add the cooked weight to log this recipe by grams. Until then, log it by servings.</p>}
            </dl>
          </aside>
        </div>
      </Page>
    </>
  );
}
