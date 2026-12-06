"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { CaretDown } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { errorText, qk, useProfile } from "@/lib/queries";

const MEASURES = [
  ["body_fat_pct", "Body fat", "%"], ["waist_cm", "Waist", "cm"], ["chest_cm", "Chest", "cm"],
  ["hips_cm", "Hips", "cm"], ["arm_cm", "Arm", "cm"], ["thigh_cm", "Thigh", "cm"],
] as const;

export function WeightSheet({ open, onClose, date }: { open: boolean; onClose: () => void; date: string }) {
  const qc = useQueryClient();
  const profile = useProfile();
  const [f, setF] = useState<Record<string, string>>({});
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (open) setF({ date, weight_kg: profile.data?.current_weight_kg ? String(profile.data.current_weight_kg) : "" });
  }, [open, date, profile.data?.current_weight_kg]);
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { date: f.date, weight_kg: Number(f.weight_kg), note: f.note || null };
      for (const [k] of MEASURES) body[k] = f[k] ? Number(f[k]) : null;
      return api("/weights", { method: "PUT", json: body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.weights });
      qc.invalidateQueries({ queryKey: qk.profile });
      toast.success("Weight recorded");
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const valid = Number(f.weight_kg) > 20 && Number(f.weight_kg) < 400 && !!f.date;
  return (
    <Sheet open={open} onClose={onClose} width={440} title="Record weight" description="One entry per day; saving again updates it."
      footer={<Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weight"><Input data-autofocus inputMode="decimal" type="number" step="0.1" suffix="kg" value={f.weight_kg ?? ""} onChange={(e) => setF({ ...f, weight_kg: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={f.date ?? ""} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        </div>
        <button onClick={() => setMore((m) => !m)} className="self-start flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink">
          <CaretDown size={12} weight="bold" className={`transition-transform duration-200 ${more ? "rotate-180" : ""}`} /> Body measurements
        </button>
        <AnimatePresence initial={false}>
          {more && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
              <div className="grid grid-cols-3 gap-3 pt-1">
                {MEASURES.map(([k, l, u]) => (
                  <Field key={k} label={l} optional><Input inputMode="decimal" type="number" step="0.1" suffix={u} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <Field label="Note" optional><Textarea rows={2} value={f.note ?? ""} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="How are you feeling?" /></Field>
      </div>
    </Sheet>
  );
}
