"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { kcal } from "@/lib/format";
import { errorText, qk, useTargets } from "@/lib/queries";
import { draftFrom, draftJson, draftValid, TargetsRow, type TargetDraft } from "./targets-editor";

type DayType = "default" | "gym" | "rest";
type Suggest = Record<DayType, { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number; bmr: number; tdee: number }>;

/**
 * Edit daily targets from wherever you are (planner, Today). Saves a new target version from today,
 * so past days keep the targets they had.
 */
export function TargetsSheet({ open, onClose, initialDayType = "default" }: { open: boolean; onClose: () => void; initialDayType?: DayType }) {
  const qc = useQueryClient();
  const targets = useTargets();
  const suggest = useQuery({ queryKey: ["suggest"], queryFn: () => api<Suggest>("/targets/suggest"), retry: false, enabled: open });
  const [dt, setDt] = useState<DayType>(initialDayType);
  const [draft, setDraft] = useState<TargetDraft>(draftFrom(null));

  useEffect(() => { if (open) setDt(initialDayType); }, [open, initialDayType]);
  useEffect(() => {
    if (!open || !targets.data) return;
    const c = targets.data.current;
    setDraft(draftFrom(c[dt] ?? c.default));
  }, [open, dt, targets.data]);

  const save = useMutation({
    mutationFn: () => api("/targets", { method: "POST", json: [{ day_type: dt, ...draftJson(draft) }] }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.targets });
      qc.invalidateQueries({ queryKey: ["day"] });
      qc.invalidateQueries({ queryKey: ["suggestions"] });
      toast.success(`${dt === "default" ? "Daily" : dt === "gym" ? "Gym-day" : "Rest-day"} targets saved`, { description: "Applies from today; past days keep their targets." });
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const c = targets.data?.current;
  const s = suggest.data;
  return (
    <Sheet open={open} onClose={onClose} width={560} title="Daily targets"
      description="What you aim to eat in a day. Plans and your daily budget count down from these."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!draftValid(draft)} loading={save.isPending} onClick={() => save.mutate()}>Save targets</Button></>}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Segmented value={dt} onChange={setDt} className="w-full" options={[
            { value: "default", label: "Every day" }, { value: "gym", label: "Gym days" }, { value: "rest", label: "Rest days" },
          ]} />
          <p className="text-[12px] text-ink-3 leading-relaxed">
            {dt === "default" ? "Used on any day without a more specific target." : c?.[dt] ? `Overrides the everyday target on ${dt} days.` : `No ${dt}-day target yet — saving creates one; until then ${dt} days use the everyday target.`}
          </p>
        </div>
        <TargetsRow label="Targets" value={draft} onChange={setDraft} suggestion={s?.[dt] ?? null} onUseSuggestion={() => s && setDraft(draftFrom(s[dt]))} />
        {s && (
          <p className="text-[12px] text-ink-3 num leading-relaxed">
            Estimated BMR {kcal(s.default.bmr)} kcal · maintenance (TDEE) {kcal(s.default.tdee)} kcal. “Use calculated” fills targets from your profile and goal.
          </p>
        )}
        {suggest.isError && <p className="text-[12px] text-ink-3">Add sex, birth date, height and weight in Settings → Profile to get calculated suggestions.</p>}
      </div>
    </Sheet>
  );
}
