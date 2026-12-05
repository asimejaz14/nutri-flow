"use client";

import { useMutation } from "@tanstack/react-query";
import { AlertCircle, Check, Wand2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { PortionEditor, type Portion } from "@/components/food/portion-editor";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/field";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { listItem } from "@/lib/motion";
import { gramsFor } from "@/lib/portion";
import type { Food, ParsedItem } from "@/lib/types";
import type { CartItem } from "./log-sheet";

interface Row {
  parsed: ParsedItem;
  food: Food | null;
  portion: Portion;
  added: boolean;
}

const EXAMPLES = ["2 chapatis, one bowl of daal and 150g chicken", "a cup of chai with milk and 2 rusks", "half plate biryani and raita"];

export function DescribeTab({ onAdd, onEstimate }: { onAdd: (items: Omit<CartItem, "key">[]) => void; onEstimate: (name: string) => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const parse = useMutation({
    mutationFn: (t: string) => api.post<{ items: ParsedItem[] }>("/parse", { text: t }),
    onSuccess: (r) =>
      setRows(
        r.items.map((p) => ({
          parsed: p,
          food: p.food,
          portion: { quantity: Number(p.quantity), unit: p.unit, serving_unit_id: p.serving_unit_id },
          added: false,
        })),
      ),
  });

  const ready = (r: Row) => !r.added && r.food && gramsFor(r.food, r.portion.quantity, r.portion.unit, r.portion.serving_unit_id) !== null;
  const addRows = (idx: number[]) => {
    const items = idx.map((i) => rows![i]).filter(ready);
    onAdd(items.map((r) => ({ name: r.food!.name, food: r.food!, ...r.portion, from: "natural_language" as const })));
    setRows((all) => all!.map((r, i) => (idx.includes(i) && ready(r) ? { ...r, added: true } : r)));
  };
  const readyIdx = rows?.map((r, i) => (ready(r) ? i : -1)).filter((i) => i >= 0) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) parse.mutate(text);
        }}
        className="flex flex-col gap-2"
      >
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) parse.mutate(text);
          }}
          rows={3}
          autoFocus
          placeholder="Type what you ate, the way you'd say it."
          aria-label="Describe what you ate"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {!rows
              ? EXAMPLES.map((ex) => (
                  <button key={ex} type="button" onClick={() => setText(ex)} className="rounded-full border border-line px-2.5 py-1 text-2xs text-muted transition-colors hover:border-line-strong hover:text-ink">
                    {ex}
                  </button>
                ))
              : null}
          </div>
          <Button type="submit" variant="secondary" icon={<Wand2 className="size-4" />} loading={parse.isPending} disabled={!text.trim()}>
            Read it
          </Button>
        </div>
      </form>
      <p className="text-2xs text-faint">Matched against your own food library on this server. Nothing is sent anywhere else.</p>

      {rows ? (
        rows.length === 0 ? (
          <p className="text-sm text-muted">Couldn&apos;t pick out any foods. Try separating them with commas.</p>
        ) : (
          <motion.ul initial="hidden" animate="show" className="flex flex-col gap-2">
            <AnimatePresence>
              {rows.map((r, i) => (
                <motion.li key={i} variants={listItem} className={cn("overflow-hidden rounded-block border bg-surface", r.added ? "border-accent-line" : "border-line")}>
                  <div className="flex flex-col gap-3 p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-2xs text-muted">“{r.parsed.text}”</p>
                        {r.food ? (
                          r.parsed.candidates.length > 1 && !r.added ? (
                            <Select
                              aria-label={`Food for “${r.parsed.text}”`}
                              value={r.food.id}
                              onChange={(e) => {
                                const f = r.parsed.candidates.find((c) => c.id === Number(e.target.value))!;
                                const d = f.servings.find((s) => s.is_default);
                                setRows((all) =>
                                  all!.map((x, j) =>
                                    j === i ? { ...x, food: f, portion: d ? { quantity: x.portion.quantity, unit: d.name, serving_unit_id: d.id } : { quantity: 100, unit: "g", serving_unit_id: null } } : x,
                                  ),
                                );
                              }}
                              className="mt-1 h-9 font-semibold"
                            >
                              {r.parsed.candidates.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <p className="mt-0.5 text-sm font-semibold">{r.food.name}</p>
                          )
                        ) : (
                          <p className="mt-0.5 text-sm font-semibold">{r.parsed.phrase}</p>
                        )}
                      </div>
                      {r.added ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-accent">
                          <Check className="size-4" /> Added
                        </span>
                      ) : r.food && r.parsed.confidence !== "high" ? (
                        <span className="shrink-0 rounded-[6px] bg-warn/12 px-1.5 py-px text-2xs font-semibold text-warn">Check match</span>
                      ) : null}
                    </div>
                    {r.food && !r.added ? (
                      <>
                        <PortionEditor food={r.food} value={r.portion} onChange={(p) => setRows((all) => all!.map((x, j) => (j === i ? { ...x, portion: p } : x)))} />
                        {r.parsed.status !== "matched" && r.parsed.message ? (
                          <p className="flex items-center gap-1.5 text-xs text-warn">
                            <AlertCircle className="size-3.5" /> {r.parsed.message}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    {!r.food ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted">Not in your library.</p>
                        <Button size="sm" variant="quiet" onClick={() => onEstimate(r.parsed.phrase)}>
                          Enter an estimate
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        )
      ) : null}
      {readyIdx.length ? (
        <Button variant="primary" className="self-end" onClick={() => addRows(readyIdx)}>
          Add {readyIdx.length === 1 ? "this item" : `${readyIdx.length} items`} to the list
        </Button>
      ) : null}
    </div>
  );
}
