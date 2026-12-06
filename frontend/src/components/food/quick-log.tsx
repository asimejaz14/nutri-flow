"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChatText, MagnifyingGlass, PencilSimpleLine, Sparkle, WarningCircle, CheckCircle, Question } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useQuickLog } from "@/components/app/quick-log-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Mark } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { addDays, niceDate, nowHHMM } from "@/lib/dates";
import { addN, emptyNutrients, grams, kcal, scaleN, unitLabel } from "@/lib/format";
import { errorText, qk, useInvalidateDay, useMealCategories, useProfile } from "@/lib/queries";
import type { Food, MealCategory, ParsedItem, Recipe } from "@/lib/types";
import { defaultPortion, nutrientsFor } from "@/lib/units";
import { FoodPicker, type Pick } from "./food-picker";
import { PortionRow, type CartLine } from "./portion-row";
import { MacroName } from "@/components/charts/macro-bar";
import { Select } from "@/components/ui/select";
import { TimeInput } from "@/components/ui/time-picker";

function guessCategory(cats: MealCategory[] | undefined): number | null {
  if (!cats?.length) return null;
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  let best = cats[0], bestD = Infinity;
  for (const c of cats) {
    if (!c.default_time) continue;
    const [h, m] = c.default_time.split(":").map(Number);
    const d = Math.abs(h * 60 + m - now);
    if (d < bestD) { best = c; bestD = d; }
  }
  return best.id;
}

let keySeq = 0;
const nextKey = () => `l${++keySeq}`;

function foodLine(food: Food, quantity?: number, unit?: string): CartLine {
  const p = quantity && unit ? { quantity, unit } : defaultPortion(food);
  const u = food.units.includes(p.unit) ? p.unit : food.units.includes(food.default_unit) ? food.default_unit : "g";
  const q = u === p.unit ? p.quantity : u === "g" ? 100 : 1;
  const { n, grams: g } = nutrientsFor(food, q, u);
  return { key: nextKey(), kind: "food", id: food.id, name: food.name, quantity: q, unit: u, units: food.units, nutrients: n, grams: g, estimate: food.data_quality === "estimate", _food: food } as CartLine & { _food: Food };
}

function recipeLine(r: Recipe, quantity = 1, unit = "serving"): CartLine {
  const units = r.serving_weight_g || r.per100 ? ["serving", "g"] : ["serving"];
  return { key: nextKey(), kind: "recipe", id: r.id, name: r.name, quantity, unit, units, nutrients: unit === "serving" ? scaleN(r.per_serving, quantity) : r.per100 ? scaleN(r.per100, quantity / 100) : null, grams: null, _recipe: r } as CartLine & { _recipe: Recipe };
}

function recompute(line: CartLine & { _food?: Food; _recipe?: Recipe }): CartLine {
  const q = typeof line.quantity === "number" ? line.quantity : 0;
  if (line._food) {
    const { n, grams: g } = nutrientsFor(line._food, q, line.unit);
    return { ...line, nutrients: q > 0 ? n : null, grams: g, error: n ? null : q > 0 ? `No ${line.unit} conversion for this food` : null };
  }
  if (line._recipe) {
    const r = line._recipe;
    const n = line.unit === "serving" ? scaleN(r.per_serving, q) : r.per100 ? scaleN(r.per100, q / 100) : null;
    return { ...line, nutrients: q > 0 ? n : null };
  }
  return line;
}

export function QuickLogSheet() {
  const { state, close } = useQuickLog();
  const profile = useProfile();
  const cats = useMealCategories();
  const qc = useQueryClient();
  const invalidate = useInvalidateDay();
  const router = useRouter();
  const today = profile.data?.today ?? new Date().toISOString().slice(0, 10);

  const [mode, setMode] = useState<"search" | "describe" | "estimate">("search");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(nowHHMM());
  const [cat, setCat] = useState<number | null>(null);
  const [lines, setLines] = useState<(CartLine & { _food?: Food; _recipe?: Recipe })[]>([]);
  const [templateId, setTemplateId] = useState<{ id: number; name: string; totals: CartLine["nutrients"] } | null>(null);

  useEffect(() => {
    if (state.open) {
      setMode(state.mode ?? "search");
      setDate(state.date ?? today);
      setTime(nowHHMM());
      setCat(state.mealCategoryId ?? guessCategory(cats.data));
      setLines([]);
      setTemplateId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);

  const totals = useMemo(() => {
    let t = emptyNutrients();
    for (const l of lines) if (l.nutrients) t = addN(t, l.nutrients);
    if (templateId?.totals) t = addN(t, templateId.totals);
    return t;
  }, [lines, templateId]);

  const onPick = (p: Pick) => {
    if (p.kind === "food") setLines((ls) => [...ls, foodLine(p.food)]);
    else if (p.kind === "recipe") setLines((ls) => [...ls, recipeLine(p.recipe)]);
    else setTemplateId({ id: p.template.id, name: p.template.name, totals: p.template.totals });
  };

  const submit = useMutation({
    mutationFn: () => {
      const items = lines.map((l) =>
        l.kind === "estimate"
          ? { estimate: { name: l.name, ...l.nutrients! }, quantity: 1, unit: "serving" }
          : { [l.kind === "food" ? "food_id" : "recipe_id"]: l.id, quantity: l.quantity, unit: l.unit },
      );
      const entryType = templateId ? "meal" : lines.some((l) => l.kind === "estimate") ? "restaurant" : lines.some((l) => l.kind === "recipe") ? "recipe" : mode === "describe" ? "natural_language" : "food";
      return api("/logs", {
        method: "POST",
        json: { date, time, meal_category_id: cat, entry_type: entryType, template_id: templateId?.id, title: templateId?.name, items },
      });
    },
    onSuccess: () => {
      invalidate(date);
      qc.invalidateQueries({ queryKey: qk.recent });
      const n = lines.length + (templateId ? 1 : 0);
      toast.success(`Logged ${n} ${n === 1 ? "item" : "items"} · ${kcal(totals.kcal)} kcal`, {
        action: { label: "View", onClick: () => router.push(date === today ? "/today" : `/journal?date=${date}`) },
      });
      close();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const invalid = lines.some((l) => !l.nutrients);
  const count = lines.length + (templateId ? 1 : 0);

  return (
    <Sheet open={state.open} onClose={close} width={560}
      title="Log food"
      description={
        <span className="flex items-center gap-2 flex-wrap">
          <Select variant="ghost" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className="font-semibold">
            {[0, -1, -2, -3, -4, -5, -6].map((o) => {
              const d = addDays(today, o);
              return <option key={d} value={d}>{o === 0 ? "Today" : o === -1 ? "Yesterday" : niceDate(d)}</option>;
            })}
          </Select>
          <span>·</span>
          <TimeInput variant="ghost" aria-label="Time" value={time} onValueChange={setTime} className="font-semibold" />
        </span>
      }
      footer={
        <div className="flex items-center gap-3 w-full">
          <div className="flex-1 min-w-0">
            <div className="num text-[15px] text-ink">{kcal(totals.kcal)} <span className="text-[12px] text-ink-3">kcal</span></div>
            <div className="num text-[11px] text-ink-3"><MacroName k="protein_g" /> {grams(totals.protein_g)} · <MacroName k="carbs_g" /> {grams(totals.carbs_g)} · <MacroName k="fat_g" /> {grams(totals.fat_g)}</div>
          </div>
          <Button variant="primary" size="lg" disabled={!count || invalid} loading={submit.isPending} onClick={() => submit.mutate()}>
            {count ? `Log ${count} ${count === 1 ? "item" : "items"}` : "Log"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label="Meal">
          {(cats.data ?? []).map((c) => (
            <button key={c.id} role="radio" aria-checked={cat === c.id} onClick={() => setCat(c.id)}
              className={cn("pressable h-9 px-4 rounded-full text-[13px] font-semibold border whitespace-nowrap",
                cat === c.id ? "bg-ink text-on-ink border-ink" : "border-line-strong text-ink-2 hover:text-ink hover:bg-surface-2")}>
              {c.name}
            </button>
          ))}
        </div>

        <Segmented value={mode} onChange={setMode} className="w-full" options={[
          { value: "search", label: <><MagnifyingGlass size={14} />Search</> },
          { value: "describe", label: <><ChatText size={14} />Describe</> },
          { value: "estimate", label: <><PencilSimpleLine size={14} />Estimate</> },
        ]} />

        {(lines.length > 0 || templateId) && (
          <div className="rounded-[var(--radius-lg)] border border-line bg-surface-2/50 px-3">
            <AnimatePresence initial={false}>
              {templateId && (
                <motion.div layout key="tpl" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center justify-between py-3 border-b border-line last:border-0">
                  <div>
                    <div className="text-[14px]">{templateId.name}</div>
                    <div className="text-[12px] text-ink-3">Saved meal</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="num text-[15px]">{kcal(templateId.totals?.kcal)}</span>
                    <button className="text-[12px] text-ink-3 hover:text-ink" onClick={() => setTemplateId(null)}>Remove</button>
                  </div>
                </motion.div>
              )}
              {lines.map((l) => (
                <PortionRow key={l.key} line={l}
                  onChange={(patch) => setLines((ls) => ls.map((x) => (x.key === l.key ? (recompute({ ...x, ...patch }) as typeof x) : x)))}
                  onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
              ))}
            </AnimatePresence>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={mode} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.18 }}>
            {mode === "search" && (
              <FoodPicker includeRecipes includeTemplates onPick={onPick}
                onCreate={(name) => { close(); router.push(`/foods/new?name=${encodeURIComponent(name)}`); }} />
            )}
            {mode === "describe" && <DescribePane onAdd={(ls) => { setLines((x) => [...x, ...ls]); setMode("search"); }} onEstimate={() => setMode("estimate")} />}
            {mode === "estimate" && <EstimatePane onAdd={(l) => { setLines((x) => [...x, l]); setMode("search"); }} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- natural language
type Row = ParsedItem & { choice: number; q: number | ""; u: string };

function DescribePane({ onAdd, onEstimate }: { onAdd: (l: (CartLine & { _food?: Food; _recipe?: Recipe })[]) => void; onEstimate: () => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const parse = useMutation({
    mutationFn: () => api<{ items: ParsedItem[] }>("/parse", { method: "POST", json: { text } }),
    onSuccess: (r) => setRows(r.items.map((it) => ({ ...it, choice: 0, q: it.quantity ?? "", u: it.unit && it.candidates[0]?.units.includes(it.unit) ? it.unit : it.resolved?.unit ?? it.candidates[0]?.default_unit ?? "g" }))),
    onError: (e) => toast.error(errorText(e)),
  });
  const add = useMutation({
    mutationFn: async () => {
      const usable = (rows ?? []).filter((r) => r.status !== "unknown" && r.candidates[r.choice] && typeof r.q === "number" && r.q > 0);
      const out: (CartLine & { _food?: Food; _recipe?: Recipe })[] = [];
      for (const r of usable) {
        const c = r.candidates[r.choice];
        if (c.kind === "food") {
          const f = await api<Food>(`/foods/${c.id}`);
          out.push(recompute({ ...foodLine(f, r.q as number, r.u), _food: f } as CartLine & { _food: Food }) as CartLine & { _food: Food });
        } else {
          const rec = await api<Recipe>(`/recipes/${c.id}`);
          out.push(recipeLine(rec, r.q as number, r.u === "g" ? "g" : "serving") as CartLine & { _recipe: Recipe });
        }
      }
      return out;
    },
    onSuccess: (ls) => { onAdd(ls); setRows(null); setText(""); },
    onError: (e) => toast.error(errorText(e)),
  });
  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const unknown = rows?.filter((r) => r.status === "unknown").length ?? 0;
  const ready = rows?.some((r) => r.status !== "unknown" && typeof r.q === "number" && r.q > 0);

  return (
    <div className="flex flex-col gap-3">
      <Textarea data-autofocus value={text} onChange={(e) => setText(e.target.value)} rows={3}
        placeholder="I ate two chapatis, one bowl of daal and 150g beef"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) parse.mutate(); }} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-ink-3 leading-snug">Matched against your own food database. Nothing is logged until you confirm.</p>
        <Button size="sm" variant="primary" disabled={!text.trim()} loading={parse.isPending} onClick={() => parse.mutate()}>
          <Sparkle size={14} weight="fill" /> Interpret
        </Button>
      </div>
      <AnimatePresence>
        {rows && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col gap-2 mt-1">
            {rows.length === 0 && <p className="text-[13px] text-ink-3">Couldn&apos;t find any foods in that text.</p>}
            {rows.map((r, i) => {
              const c = r.candidates[r.choice];
              const Icon = r.status === "matched" ? CheckCircle : r.status === "unknown" ? WarningCircle : Question;
              return (
                <div key={i} className={cn("rounded-[var(--radius-md)] border p-3 flex flex-col gap-2", r.status === "unknown" ? "border-[color-mix(in_oklch,var(--warn)_45%,transparent)] bg-warn-soft/40" : "border-line")}>
                  <div className="flex items-center gap-2 text-[12px] text-ink-3">
                    <Icon size={14} weight="fill" className={r.status === "matched" ? "text-ok" : r.status === "unknown" ? "text-warn" : "text-ink-3"} />
                    “{r.raw}”
                    {r.status === "needs_quantity" && <Mark tone="warn">Quantity needed</Mark>}
                    {r.status === "ambiguous" && <Mark>Check match</Mark>}
                  </div>
                  {r.status === "unknown" ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] text-ink-2">Not in your database.</span>
                      <Button size="sm" variant="secondary" onClick={onEstimate}>Log as estimate</Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-[1fr_88px_110px] gap-2">
                      <Select aria-label="Matched food" className="field-input !h-9 text-[13px]" value={r.choice} onChange={(e) => update(i, { choice: Number(e.target.value), u: r.candidates[Number(e.target.value)].default_unit })}>
                        {r.candidates.map((cand, j) => <option key={j} value={j}>{cand.name}{cand.kind === "recipe" ? " (recipe)" : ""}</option>)}
                      </Select>
                      <input aria-label="Quantity" inputMode="decimal" type="number" className="field-input !h-9 num text-center" value={r.q} aria-invalid={r.q === "" || undefined}
                        onChange={(e) => update(i, { q: e.target.value === "" ? "" : Number(e.target.value) })} placeholder="Qty" />
                      <Select aria-label="Unit" className="field-input !h-9 text-[13px]" value={r.u} onChange={(e) => update(i, { u: e.target.value })}>
                        {(c?.units ?? ["g"]).map((u) => <option key={u} value={u}>{unitLabel(u, 2)}</option>)}
                      </Select>
                    </div>
                  )}
                </div>
              );
            })}
            {rows.length > 0 && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] text-ink-3">{unknown ? `${unknown} unknown — log separately as an estimate` : "Review the matches, then add them."}</span>
                <Button size="sm" variant="primary" disabled={!ready} loading={add.isPending} onClick={() => add.mutate()}>Add to entry</Button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------- estimate
function EstimatePane({ onAdd }: { onAdd: (l: CartLine) => void }) {
  const [f, setF] = useState({ name: "", kcal: "", protein_g: "", carbs_g: "", fat_g: "", portion_g: "" });
  const [save, setSave] = useState(false);
  const qc = useQueryClient();
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const valid = f.name.trim() && f.kcal !== "" && num(f.kcal) >= 0 && (!save || num(f.portion_g) > 0);
  const add = useMutation({
    mutationFn: async () => {
      const n = { kcal: num(f.kcal), protein_g: num(f.protein_g), carbs_g: num(f.carbs_g), fat_g: num(f.fat_g), fiber_g: 0, sugar_g: 0 };
      if (save) {
        const g = num(f.portion_g);
        const per = (v: number) => (v / g) * 100;
        const food = await api<Food>("/foods", {
          method: "POST",
          json: { name: f.name.trim(), kcal: per(n.kcal), protein_g: per(n.protein_g), carbs_g: per(n.carbs_g), fat_g: per(n.fat_g), data_quality: "estimate",
                  confidence: "low", preparation: "prepared", servings: [{ name: "serving", grams: g }], default_unit: "serving", source_ref: "User estimate" },
        });
        qc.invalidateQueries({ queryKey: ["foods"] });
        return { ...foodLine(food, 1, "serving"), _food: food } as CartLine;
      }
      return { key: nextKey(), kind: "estimate", name: f.name.trim(), quantity: 1, unit: "serving", units: ["serving"], nutrients: n, grams: null, estimate: true } as CartLine;
    },
    onSuccess: (l) => { onAdd(l); setF({ name: "", kcal: "", protein_g: "", carbs_g: "", fat_g: "", portion_g: "" }); },
    onError: (e) => toast.error(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-[var(--radius-md)] bg-warn-soft/60 border border-[color-mix(in_oklch,var(--warn)_30%,transparent)] px-3 py-2.5 text-[12px] text-ink-2 leading-relaxed">
        For restaurant meals or foods not in your library. Estimated entries are clearly marked in your journal and never presented as exact.
      </div>
      <Field label="What did you eat?"><Input data-autofocus value={f.name} onChange={set("name")} placeholder="Restaurant chicken karahi, half plate" /></Field>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Energy"><Input inputMode="decimal" type="number" suffix="kcal" value={f.kcal} onChange={set("kcal")} /></Field>
        <Field label="Protein" optional><Input inputMode="decimal" type="number" suffix="g" value={f.protein_g} onChange={set("protein_g")} /></Field>
        <Field label="Carbs" optional><Input inputMode="decimal" type="number" suffix="g" value={f.carbs_g} onChange={set("carbs_g")} /></Field>
        <Field label="Fat" optional><Input inputMode="decimal" type="number" suffix="g" value={f.fat_g} onChange={set("fat_g")} /></Field>
      </div>
      <label className="flex items-start gap-2.5 text-[13px] text-ink-2 cursor-pointer">
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="mt-0.5 accent-[var(--accent)] size-4" />
        <span>Save to my food library as an estimate<span className="block text-[12px] text-ink-3">Needs the approximate portion weight so it can be scaled later.</span></span>
      </label>
      <AnimatePresence initial={false}>
        {save && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <Field label="Portion weight"><Input inputMode="decimal" type="number" suffix="g" value={f.portion_g} onChange={set("portion_g")} /></Field>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex justify-end"><Button variant="primary" size="sm" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>Add estimate</Button></div>
    </div>
  );
}
