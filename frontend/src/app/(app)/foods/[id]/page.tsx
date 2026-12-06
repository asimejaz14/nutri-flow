"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Copy, PencilSimple, Star, Trash, Info } from "@phosphor-icons/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { FoodIcon } from "@/components/food/food-icon";
import { draftErrors, draftPayload, FoodForm, foodDraft, type FoodDraft } from "@/components/food/food-form";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { Mark, Skeleton } from "@/components/ui/misc";
import { NumberStepper } from "@/components/ui/number-stepper";
import { api } from "@/lib/api";
import { grams, kcal, PREP_LABEL, QUALITY_LABEL, unitLabel } from "@/lib/format";
import { errorText, qk, useFood } from "@/lib/queries";
import type { FoodFull } from "@/lib/types";
import { nutrientsFor, stepFor } from "@/lib/units";
import { Select } from "@/components/ui/select";

export default function FoodDetail() {
  const { id } = useParams<{ id: string }>();
  const fid = Number(id);
  const food = useFood(fid);
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<FoodDraft | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  useEffect(() => { if (food.data) setDraft(foodDraft(food.data)); }, [food.data]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ["foods"] }); qc.invalidateQueries({ queryKey: qk.food(fid) }); };
  const save = useMutation({
    mutationFn: () => api<FoodFull>(`/foods/${fid}`, { method: "PATCH", json: draftPayload(draft!) }),
    onSuccess: (f) => {
      refresh();
      setEditing(false);
      if (f.id !== fid) {
        toast.success("Saved as your personal version", { description: "Seed foods stay unchanged; your copy replaces it in search." });
        router.replace(`/foods/${f.id}`);
      } else toast.success("Food updated", { description: "Past journal entries keep the values they were logged with." });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const dup = useMutation({ mutationFn: () => api<FoodFull>(`/foods/${fid}/duplicate`, { method: "POST" }), onSuccess: (f) => { refresh(); router.push(`/foods/${f.id}`); toast.success("Duplicated"); } });
  const fav = useMutation({ mutationFn: () => api(`/foods/${fid}/pref`, { method: "PUT", json: { is_favorite: !food.data?.favorite } }), onSuccess: refresh });
  const archive = useMutation({ mutationFn: (a: boolean) => api(`/foods/${fid}/archive?archived=${a}`, { method: "POST" }), onSuccess: (_, a) => { refresh(); toast.success(a ? "Archived" : "Restored"); } });
  const del = useMutation({
    mutationFn: () => api<{ result: string }>(`/foods/${fid}`, { method: "DELETE" }),
    onSuccess: (r) => {
      refresh();
      toast.success(r.result === "deleted" ? "Food deleted" : r.result === "archived" ? "Archived instead — it's used in your history" : "Hidden from your library");
      router.push("/foods");
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (!food.data || !draft) return <Page className="pt-10"><Skeleton className="h-96 rounded-[var(--radius-lg)]" /></Page>;
  const f = food.data;
  const onSave = () => {
    setShowErrors(true);
    if (Object.keys(draftErrors(draft)).length) return toast.error("Check the highlighted fields");
    save.mutate();
  };

  return (
    <>
      <PageHeader
        eyebrow={<Link href="/foods" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} />Foods</Link>}
        title={<TwoTone name={f.name} />}
        actions={editing ? (
          <>
            <Button variant="ghost" onClick={() => { setEditing(false); setDraft(foodDraft(f)); setShowErrors(false); }}>Cancel</Button>
            <Button variant="primary" loading={save.isPending} onClick={onSave}>{f.is_system ? "Save my version" : "Save changes"}</Button>
          </>
        ) : (
          <>
            <Button size="icon" variant="secondary" aria-label={f.favorite ? "Unfavourite" : "Favourite"} aria-pressed={f.favorite} onClick={() => fav.mutate()}>
              <Star size={16} weight={f.favorite ? "fill" : "regular"} className={f.favorite ? "text-accent-text" : ""} />
            </Button>
            <Button variant="secondary" onClick={() => dup.mutate()} loading={dup.isPending}><Copy size={15} />Duplicate</Button>
            <Button variant="primary" onClick={() => setEditing(true)}><PencilSimple size={15} />Edit</Button>
          </>
        )}
      >
        <div className="flex gap-1.5 mt-3 flex-wrap">
          {f.category && <Mark>{f.category}</Mark>}
          <Mark>{PREP_LABEL[f.preparation]}</Mark>
          <Mark>{f.nutrient_basis === "raw" ? "Per raw weight" : f.nutrient_basis === "cooked" ? "Per cooked weight" : "As eaten"}</Mark>
          <Mark tone={f.data_quality === "estimate" ? "warn" : f.data_quality === "reference" ? "accent" : "neutral"}>{QUALITY_LABEL[f.data_quality]} · {f.confidence} confidence</Mark>
          {f.is_archived && <Mark tone="danger">Archived</Mark>}
        </div>
      </PageHeader>
      <Page>
        {editing ? (
          <div className="card p-5 md:p-7 max-w-[860px]">
            {f.is_system && (
              <p className="mb-6 text-[13px] text-ink-2 flex gap-2 items-start bg-accent-soft/50 border border-accent-line rounded-[var(--radius-md)] p-3">
                <Info size={16} className="text-accent-strong mt-0.5 shrink-0" />
                This is a seed food. Saving creates your personal version, used everywhere in your account. The original stays intact, and re-seeding never overwrites your edits.
              </p>
            )}
            <FoodForm value={draft} onChange={setDraft} showErrors={showErrors} />
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
            <div className="flex flex-col gap-6 min-w-0">
              <section className="card p-6 md:p-8">
                <div className="flex flex-wrap items-end justify-between gap-6">
                  <div className="flex items-end gap-3">
                    <FoodIcon category={f.category} size={64} />
                    <div>
                      <div className="flex items-start gap-2">
                        <span className="display text-[88px] leading-[0.85] font-extralight tracking-[-0.06em]">{kcal(f.per100.kcal)}</span>
                        <span className="pt-2 leading-none"><span className="display block text-[16px] font-semibold">KCAL</span><span className="label-caps">per 100 g</span></span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {([["Protein", f.per100.protein_g], ["Carbs", f.per100.carbs_g], ["Fat", f.per100.fat_g]] as const).map(([l, v]) => (
                      <span key={l} className="h-8 px-3.5 rounded-full bg-surface-2 text-[12px] font-bold uppercase tracking-[0.04em] inline-flex items-center num">{grams(v)}g {l}</span>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-7">
                  {([["Protein", f.per100.protein_g, "var(--protein-tint)", "var(--protein)"], ["Carbs", f.per100.carbs_g, "var(--carbs-tint)", "var(--carbs)"], ["Fat", f.per100.fat_g, "var(--fat-tint)", "var(--fat)"]] as const).map(([l, v, bg, fg]) => (
                    <div key={l} className="rounded-[var(--radius-lg)] p-4 md:p-5 flex flex-col items-center text-center gap-2" style={{ background: bg }}>
                      <span className="size-10 rounded-full bg-surface grid place-items-center"><span className="size-3 rounded-full" style={{ background: fg }} /></span>
                      <span className="text-[13px] font-bold text-ink-2">{l}</span>
                      <span className="display text-[24px] font-light leading-none">{grams(v)} g</span>
                    </div>
                  ))}
                </div>
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 mt-6">
                  {([["Fibre", f.per100.fiber_g, "g"], ["Sugar", f.per100.sugar_g, "g"], ["Sodium", f.per100.extra?.sodium_mg, "mg"]] as const).map(([l, v, u]) => (
                    <div key={l} className="flex items-baseline justify-between py-3 border-b border-line">
                      <dt className="text-[13px] text-ink-2 font-medium">{l}</dt>
                      <dd className="num text-[14px] font-bold">{v == null ? "—" : `${grams(v)} ${u}`}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <PortionCalc food={f} />
            </div>
            <aside className="flex flex-col gap-4">
              <section className="card p-5 text-[13px] flex flex-col gap-3">
                <h3 className="text-[13px] font-semibold text-ink-2">Units</h3>
                <ul className="flex flex-col gap-1.5">
                  {f.servings.map((s) => <li key={s.name} className="flex justify-between"><span className="text-ink-2">1 {unitLabel(s.name)}</span><span className="num">{grams(s.grams)} g</span></li>)}
                  {f.density_g_per_ml && <li className="flex justify-between"><span className="text-ink-2">Density</span><span className="num">{f.density_g_per_ml} g/ml</span></li>}
                  {!f.servings.length && !f.density_g_per_ml && <li className="text-ink-3">Grams only</li>}
                </ul>
                {f.aliases.length > 0 && <>
                  <h3 className="text-[13px] font-semibold text-ink-2 pt-2">Also known as</h3>
                  <p className="text-ink-2 leading-relaxed">{f.aliases.join(", ")}</p>
                </>}
              </section>
              <section className="card p-5 text-[13px] flex flex-col gap-2">
                <h3 className="text-[13px] font-semibold text-ink-2">Source</h3>
                <p className="text-ink-2">{f.source?.name ?? f.source_ref ?? "Your own entry"}</p>
                {f.source?.citation && <p className="text-[12px] text-ink-3 leading-relaxed">{f.source.citation}</p>}
                {f.data_quality === "estimate" && <p className="text-[12px] text-ink-3 leading-relaxed">Values are estimates. Composite dishes vary a lot with oil and water content — build your own recipe for accuracy.</p>}
              </section>
              <div className="flex flex-col gap-2">
                {!f.is_system && (
                  <Button variant="secondary" onClick={() => archive.mutate(!f.is_archived)}><Archive size={15} />{f.is_archived ? "Restore from archive" : "Archive"}</Button>
                )}
                <Button variant="ghost" className="text-danger hover:text-danger hover:bg-danger-soft" onClick={async () => {
                  if (await confirm({
                    title: f.is_system ? "Hide this food?" : `Delete ${f.name}?`,
                    body: f.is_system ? "Seed foods can't be deleted; it will be hidden from your library." : "If this food appears in your journal, recipes or plans it will be archived instead so your history stays accurate.",
                    confirmLabel: f.is_system ? "Hide" : "Delete", danger: true,
                  })) del.mutate();
                }}><Trash size={15} />{f.is_system ? "Hide from library" : "Delete"}</Button>
              </div>
            </aside>
          </div>
        )}
      </Page>
    </>
  );
}

function PortionCalc({ food }: { food: FoodFull }) {
  const [q, setQ] = useState<number | "">(food.default_unit === "g" ? 100 : 1);
  const [u, setU] = useState(food.default_unit || "g");
  const r = useMemo(() => (typeof q === "number" ? nutrientsFor(food, q, u) : { n: null, grams: null }), [food, q, u]);
  return (
    <section className="card p-6 md:p-7">
      <h3 className="display text-[19px] font-medium tracking-[-0.025em] mb-4">Portion calculator</h3>
      <div className="flex gap-2 flex-wrap items-center">
        <NumberStepper className="w-40" value={q} step={stepFor(u)} onChange={setQ} ariaLabel="Quantity" />
        <Select aria-label="Unit" className="field-input !w-auto" value={u} onChange={(e) => setU(e.target.value)}>
          {food.units.map((x) => <option key={x} value={x}>{unitLabel(x, 2)}</option>)}
        </Select>
        {r.grams != null && u !== "g" && <span className="num text-[13px] text-ink-3">= {grams(r.grams)} g</span>}
      </div>
      {r.n && (
        <div className="grid grid-cols-4 gap-2 mt-4">
          {([["kcal", kcal(r.n.kcal)], ["Protein", `${grams(r.n.protein_g)} g`], ["Carbs", `${grams(r.n.carbs_g)} g`], ["Fat", `${grams(r.n.fat_g)} g`]] as const).map(([l, v]) => (
            <div key={l} className="rounded-[var(--radius-md)] bg-surface-2 px-4 py-3">
              <div className="text-[11.5px] font-bold text-ink-3">{l}</div>
              <div className="display text-[22px] font-light">{v}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** "Chicken breast, skinless, grilled" → bold primary name, lighter qualifiers. */
function TwoTone({ name }: { name: string }) {
  const m = name.match(/^([^,(]+)([,(].*)?$/);
  return (
    <>
      <span className="font-medium">{m?.[1]?.trim() ?? name}</span>
      {m?.[2] && <span className="block text-ink-3 font-light text-[0.62em] tracking-[-0.03em] mt-1">{m[2].replace(/^,\s*/, "").replace(/^\((.*)\)$/, "$1")}</span>}
    </>
  );
}
