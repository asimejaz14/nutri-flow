"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useTheme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { KG_PER_LB } from "@/lib/format";

export function WeightSheet({ open, onOpenChange, date }: { open: boolean; onOpenChange: (o: boolean) => void; date: string }) {
  const { prefs } = useTheme();
  const imperial = prefs.units === "imperial";
  const [w, setW] = useState("");
  const [bf, setBf] = useState("");
  const [note, setNote] = useState("");
  const [d, setD] = useState(date);
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      api.post("/weights", {
        entry_date: d,
        weight_kg: imperial ? Number(w) * KG_PER_LB : Number(w),
        body_fat_pct: bf ? Number(bf) : null,
        note: note || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["progress"] });
      qc.invalidateQueries({ queryKey: ["weights"] });
      qc.invalidateQueries({ queryKey: ["profile"] });
      toast.success("Weight recorded");
      onOpenChange(false);
      setW("");
      setBf("");
      setNote("");
    },
  });
  const valid = Number(w) > 0;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Record weight"
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      }
    >
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Field label="Weight">
          <Input autoFocus inputMode="decimal" type="number" step="0.1" value={w} onChange={(e) => setW(e.target.value)} suffix={imperial ? "lb" : "kg"} />
        </Field>
        <Field label="Date">
          <Input type="date" value={d} onChange={(e) => setD(e.target.value)} />
        </Field>
        <Field label="Body fat (optional)">
          <Input inputMode="decimal" type="number" step="0.1" value={bf} onChange={(e) => setBf(e.target.value)} suffix="%" />
        </Field>
        <Field label="Note" className="col-span-2">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Morning, after waking" />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
