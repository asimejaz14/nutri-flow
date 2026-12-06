"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Calculator, Plus, Trash, UsersThree } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { EmptyState, Mark } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { ACTIVITY_LABEL } from "@/lib/format";
import { errorText, qk, useHousehold, useMealCategories } from "@/lib/queries";
import type { HouseholdMember } from "@/lib/types";

type Draft = Omit<HouseholdMember, "id"> & { id?: number };
const blank = (): Draft => ({ name: "", relation: "", portion_factor: 1, sex: null, age: null, activity_level: "light", meal_category_ids: [], is_active: true });

export function portionLabel(f: number) {
  return `${Math.round(f * 100)}% of your portion`;
}

/** Household members: people you cook for. No targets — only a portion size relative to yours, and which meals they share. */
export function HouseholdEditor() {
  const members = useHousehold();
  const cats = useMealCategories();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Draft | null>(null);
  const inv = () => { qc.invalidateQueries({ queryKey: qk.household }); qc.invalidateQueries({ queryKey: ["day"] }); qc.invalidateQueries({ queryKey: ["cooking"] }); };
  const del = useMutation({ mutationFn: (id: number) => api(`/household/${id}`, { method: "DELETE" }), onSuccess: () => { inv(); toast.success("Removed from household"); }, onError: (e) => toast.error(errorText(e)) });
  const catName = (id: number) => cats.data?.find((c) => c.id === id)?.name;

  return (
    <>
      <div className="card p-5 md:p-6">
        {!members.data?.length ? (
          <EmptyState className="!py-4" icon={<UsersThree size={22} weight="duotone" />} title="Just you for now"
            body="Add the people you cook for. They don't get targets — NutriLoop just scales your planned portions so you know how much to cook for everyone."
            action={<Button size="sm" variant="primary" onClick={() => setEditing(blank())}><Plus size={14} weight="bold" />Add a person</Button>} />
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 rounded-[16px] bg-surface-2 px-4 py-3">
              <span className="size-10 rounded-full bg-ink text-on-ink grid place-items-center text-[13px] font-bold">You</span>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-bold">You</div>
                <div className="text-[12px] text-ink-3">Your targets decide the planned portions · 100%</div>
              </div>
            </div>
            {members.data.map((m) => (
              <div key={m.id} className={cn("flex items-center gap-3 rounded-[16px] px-4 py-3 ring-1 ring-line", !m.is_active && "opacity-55")}>
                <span className="size-10 rounded-full bg-accent text-accent-ink grid place-items-center text-[14px] font-bold">{m.name[0]?.toUpperCase()}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2"><span className="text-[14px] font-bold">{m.name}</span>{m.relation && <span className="text-[12px] text-ink-3">{m.relation}</span>}{!m.is_active && <Mark>Away</Mark>}</div>
                  <div className="text-[12px] text-ink-3 truncate">
                    {portionLabel(m.portion_factor)} · {m.meal_category_ids.length ? m.meal_category_ids.map(catName).filter(Boolean).join(", ") : "every meal"}
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setEditing({ ...m })}>Edit</Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${m.name}`} onClick={async () => (await confirm({ title: `Remove ${m.name}?`, body: "Your own journal, targets and plans are not affected.", confirmLabel: "Remove", danger: true })) && del.mutate(m.id)}>
                  <Trash size={15} />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" className="self-start mt-2" onClick={() => setEditing(blank())}><Plus size={14} weight="bold" />Add a person</Button>
          </div>
        )}
      </div>
      <MemberSheet draft={editing} onClose={() => setEditing(null)} onSaved={() => { inv(); setEditing(null); }} />
    </>
  );
}

function MemberSheet({ draft, onClose, onSaved }: { draft: Draft | null; onClose: () => void; onSaved: () => void }) {
  const cats = useMealCategories();
  const [d, setD] = useState<Draft>(blank());
  const [allMeals, setAllMeals] = useState(true);
  useEffect(() => { if (draft) { setD(draft); setAllMeals(!draft.meal_category_ids.length); } }, [draft]);
  const save = useMutation({
    mutationFn: () => {
      const body = { ...d, relation: d.relation || null, meal_category_ids: allMeals ? [] : d.meal_category_ids };
      return d.id ? api(`/household/${d.id}`, { method: "PUT", json: body }) : api("/household", { method: "POST", json: body });
    },
    onSuccess: () => { toast.success(d.id ? "Saved" : `${d.name} added to your household`); onSaved(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const estimate = useMutation({
    mutationFn: () => api<{ portion_factor: number; member_kcal: number; your_target_kcal: number | null }>("/household/estimate", { method: "POST", json: { sex: d.sex, age: d.age, activity_level: d.activity_level } }),
    onSuccess: (r) => { setD((x) => ({ ...x, portion_factor: r.portion_factor })); toast.success(`Suggested ${Math.round(r.portion_factor * 100)}%`, { description: `≈${Math.round(r.member_kcal)} kcal/day needs vs your ${r.your_target_kcal ? Math.round(r.your_target_kcal) : "—"} kcal target. Adjust to what they really eat.` }); },
    onError: (e) => toast.error(errorText(e)),
  });
  const toggleCat = (id: number) => setD((x) => ({ ...x, meal_category_ids: x.meal_category_ids.includes(id) ? x.meal_category_ids.filter((c) => c !== id) : [...x.meal_category_ids, id] }));
  const valid = d.name.trim() && (allMeals || d.meal_category_ids.length > 0);

  return (
    <Sheet open={!!draft} onClose={onClose} width={520} title={d.id ? `Edit ${d.name || "person"}` : "Add a person"}
      description="They share your meals; only the amount you cook changes."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><Input data-autofocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Ammi" /></Field>
          <Field label="Relation" optional><Input value={d.relation ?? ""} onChange={(e) => setD({ ...d, relation: e.target.value })} placeholder="Mother" /></Field>
        </div>

        <section className="rounded-[var(--radius-lg)] bg-surface-2 p-5">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="label-caps">Portion size</div>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="display text-[48px] font-extralight leading-none tracking-[-0.05em]">{Math.round(d.portion_factor * 100)}</span>
                <span className="text-[13px] font-bold text-ink-3">% of yours</span>
              </div>
            </div>
            <div className="flex gap-1">
              {[0.5, 0.75, 1, 1.25].map((f) => (
                <button key={f} onClick={() => setD({ ...d, portion_factor: f })} className={cn("pressable h-8 px-3 rounded-full text-[12px] font-bold num", d.portion_factor === f ? "bg-ink text-on-ink" : "bg-surface hover:bg-surface-3")}>{f}×</button>
              ))}
            </div>
          </div>
          <input type="range" min={0.25} max={2} step={0.05} value={d.portion_factor} aria-label="Portion size relative to yours"
            onChange={(e) => setD({ ...d, portion_factor: Number(e.target.value) })} className="w-full mt-4 accent-[var(--ink)] cursor-pointer" />
          <p className="text-[12px] text-ink-3 mt-1">If you eat 2 rotis, {d.name || "they"} would get {Math.max(0.5, Math.round(2 * d.portion_factor * 2) / 2)}.</p>

          <details className="mt-4 group">
            <summary className="list-none inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink-2 hover:text-ink"><Calculator size={14} weight="bold" />Not sure? Estimate it</summary>
            <AnimatePresence initial={false}>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-3 gap-2 mt-3">
                <Select aria-label="Sex" value={d.sex ?? ""} onChange={(e) => setD({ ...d, sex: (e.target.value || null) as Draft["sex"] })}><option value="">Sex</option><option value="female">Female</option><option value="male">Male</option></Select>
                <Input aria-label="Age" inputMode="numeric" type="number" placeholder="Age" value={d.age ?? ""} onChange={(e) => setD({ ...d, age: e.target.value ? Number(e.target.value) : null })} />
                <Select aria-label="Activity" value={d.activity_level ?? "light"} onChange={(e) => setD({ ...d, activity_level: e.target.value })}>{Object.entries(ACTIVITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                <Button size="sm" variant="secondary" className="col-span-3 justify-self-start" loading={estimate.isPending} onClick={() => estimate.mutate()}>Suggest a portion size</Button>
                <p className="col-span-3 text-[11.5px] text-ink-3 leading-relaxed">A rough guide from typical needs for their age and activity, compared with your calorie target. Their real appetite matters more — adjust freely.</p>
              </motion.div>
            </AnimatePresence>
          </details>
        </section>

        <Field label="Meals they share">
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2.5 text-[13.5px] cursor-pointer">
              <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={allMeals} onChange={(e) => setAllMeals(e.target.checked)} />Every meal
            </label>
            {!allMeals && (
              <div className="flex gap-1.5 flex-wrap">
                {cats.data?.map((c) => {
                  const on = d.meal_category_ids.includes(c.id);
                  return <button key={c.id} aria-pressed={on} onClick={() => toggleCat(c.id)} className={cn("pressable h-9 px-4 rounded-full text-[13px] font-semibold", on ? "bg-ink text-on-ink" : "bg-surface-2 text-ink-2 hover:bg-surface-3")}>{c.name}</button>;
                })}
              </div>
            )}
            <p className="text-[12px] text-ink-3">You can still change who&apos;s eating any single meal from Today or in a plan.</p>
          </div>
        </Field>

        <label className="flex items-center gap-2.5 text-[13.5px] cursor-pointer">
          <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={!d.is_active} onChange={(e) => setD({ ...d, is_active: !e.target.checked })} />
          Away for now <span className="text-ink-3">(pauses them without deleting)</span>
        </label>
      </div>
    </Sheet>
  );
}
