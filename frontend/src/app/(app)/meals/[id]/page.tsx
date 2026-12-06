"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, Trash } from "@phosphor-icons/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { useQuickLog } from "@/components/app/quick-log-context";
import { MacroInline } from "@/components/charts/macro-bar";
import { fromItem, ItemsEditor, itemsValid, toPayload, totalOf, type EditorItem } from "@/components/food/items-editor";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { kcal } from "@/lib/format";
import { errorText, qk, useMealCategories } from "@/lib/queries";
import type { MealTemplate } from "@/lib/types";

export default function SavedMealPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const tpl = useQuery({ queryKey: ["template", id], queryFn: () => api<MealTemplate>(`/meal-templates/${id}`), enabled: !isNew });
  if (!isNew && !tpl.data) return <Page className="pt-10"><Skeleton className="h-80 rounded-[var(--radius-lg)]" /></Page>;
  return <Editor key={tpl.data?.id ?? "new"} tpl={tpl.data} />;
}

function Editor({ tpl }: { tpl?: MealTemplate }) {
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cats = useMealCategories();
  const ql = useQuickLog();
  const [name, setName] = useState(tpl?.name ?? "");
  const [cat, setCat] = useState(tpl?.meal_category_id ? String(tpl.meal_category_id) : "");
  const [items, setItems] = useState<EditorItem[]>([]);
  useEffect(() => { if (tpl) setItems(tpl.items.map(fromItem)); }, [tpl]);
  const totals = useMemo(() => totalOf(items), [items]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), meal_category_id: cat ? Number(cat) : null, items: toPayload(items) };
      return tpl ? api<MealTemplate>(`/meal-templates/${tpl.id}`, { method: "PUT", json: body }) : api<MealTemplate>("/meal-templates", { method: "POST", json: body });
    },
    onSuccess: (t) => { qc.invalidateQueries({ queryKey: qk.templates }); qc.invalidateQueries({ queryKey: ["template"] }); toast.success("Saved meal stored"); if (!tpl) router.replace(`/meals/${t.id}`); },
    onError: (e) => toast.error(errorText(e)),
  });
  const dup = useMutation({ mutationFn: () => api<MealTemplate>(`/meal-templates/${tpl!.id}/duplicate`, { method: "POST" }), onSuccess: (t) => { qc.invalidateQueries({ queryKey: qk.templates }); router.push(`/meals/${t.id}`); } });
  const del = useMutation({ mutationFn: () => api(`/meal-templates/${tpl!.id}`, { method: "DELETE" }), onSuccess: () => { qc.invalidateQueries({ queryKey: qk.templates }); router.push("/recipes"); toast.success("Deleted"); } });
  const valid = name.trim() && items.length && itemsValid(items);

  return (
    <>
      <PageHeader eyebrow={<Link href="/recipes" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} />Recipes & meals</Link>} title={tpl ? tpl.name : "New saved meal"}
        actions={<>
          {tpl && <Button variant="ghost" size="icon" aria-label="Duplicate" onClick={() => dup.mutate()}><Copy size={16} /></Button>}
          {tpl && <Button variant="ghost" size="icon" aria-label="Delete" onClick={async () => (await confirm({ title: "Delete saved meal?", body: "Journal entries made from it are not affected.", confirmLabel: "Delete", danger: true })) && del.mutate()}><Trash size={16} /></Button>}
          {tpl && <Button variant="secondary" onClick={() => ql.open({ mealCategoryId: tpl.meal_category_id })}>Log it</Button>}
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>} />
      <Page>
        <div className="card p-5 md:p-6 max-w-[860px] flex flex-col gap-5">
          <div className="grid sm:grid-cols-[1fr_220px] gap-4">
            <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Usual breakfast" /></Field>
            <Field label="Usually eaten at"><Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Any meal</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          </div>
          <ItemsEditor items={items} onChange={setItems} />
          <div className="flex items-center justify-between border-t border-line pt-4">
            <MacroInline n={totals} />
            <span className="num text-[18px]">{kcal(totals.kcal)} <span className="text-[12px] text-ink-3">kcal</span></span>
          </div>
        </div>
      </Page>
    </>
  );
}
