"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FONT_STACKS, useTheme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/tabs";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmt, shortDate, todayISO } from "@/lib/format";
import { qk, useFoodCategories, useMealCategories, useProfile, useSchedule, useTargets } from "@/lib/queries";
import type { Preferences, Profile, ScheduleDay } from "@/lib/types";
import { ProfileForm, toDraft, type ProfileDraft } from "./profile-form";
import { ScheduleEditor } from "./schedule-editor";
import { draftFrom, macroKcal, TargetsEditor, targetsPayload, type TargetsDraft } from "./targets-editor";

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="scroll-mt-6 border-t border-line pt-8 first:border-0 first:pt-0">
      <h2 id={`${id}-t`} className="text-lg font-bold tracking-tight">
        {title}
      </h2>
      {description ? <p className="mt-1 max-w-prose text-sm text-muted">{description}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function ProfileSection() {
  const profile = useProfile();
  const qc = useQueryClient();
  const [d, setD] = useState<ProfileDraft | null>(null);
  useEffect(() => {
    if (profile.data && !d) setD(toDraft(profile.data));
  }, [profile.data, d]);
  const save = useMutation({
    mutationFn: () => api.put<Profile>("/profile", d),
    onSuccess: (p) => {
      qc.setQueryData(qk.profile, p);
      qc.invalidateQueries({ queryKey: qk.me });
      toast.success("Profile saved");
    },
  });
  if (!d) return <Skeleton className="h-64" />;
  return (
    <div className="flex flex-col gap-4">
      <ProfileForm value={d} onChange={setD} />
      <Button variant="primary" className="self-start" loading={save.isPending} onClick={() => save.mutate()}>
        Save profile
      </Button>
    </div>
  );
}

export function TargetsSection() {
  const targets = useTargets();
  const profile = useProfile();
  const qc = useQueryClient();
  const [d, setD] = useState<TargetsDraft | null>(null);
  const [from, setFrom] = useState(todayISO());
  useEffect(() => {
    if (targets.data && profile.data && !d) setD(draftFrom(targets.data, profile.data.estimates));
  }, [targets.data, profile.data, d]);
  const save = useMutation({
    mutationFn: () => {
      for (const col of d!.use_day_types ? (["default", "gym", "rest"] as const) : (["default"] as const)) {
        if (Object.values(d![col]).some((x) => !Number.isFinite(x))) throw new Error("Fill in every target.");
        const mk = macroKcal(d![col]);
        if (mk > d![col].energy_kcal * 1.25 || mk < d![col].energy_kcal * 0.6) throw new Error("Protein, carbs and fat should roughly add up to the energy target.");
      }
      return api.put("/targets", targetsPayload(d!, from));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.targets });
      qc.invalidateQueries({ queryKey: ["day"] });
      toast.success(from === todayISO() ? "Targets updated from today" : `Targets will change on ${shortDate(from)}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!d || !profile.data) return <Skeleton className="h-72" />;
  const history = targets.data?.history ?? [];
  return (
    <div className="flex flex-col gap-5">
      <TargetsEditor value={d} onChange={setD} estimates={profile.data.estimates} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Starting" hint="Past days keep the targets they had.">
          <Input type="date" min={todayISO()} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
          Save targets
        </Button>
      </div>
      {history.length > 1 ? (
        <details className="rounded-block border border-line">
          <summary className="px-4 py-3 text-sm font-semibold">Target history</summary>
          <table className="tnum w-full border-t border-line text-xs">
            <thead className="text-muted">
              <tr>
                <th className="px-4 py-2 text-left font-medium">From</th>
                <th className="px-2 py-2 text-left font-medium">Applies to</th>
                <th className="px-2 py-2 text-right font-medium">kcal</th>
                <th className="px-2 py-2 text-right font-medium">P</th>
                <th className="px-2 py-2 text-right font-medium">C</th>
                <th className="px-4 py-2 text-right font-medium">F</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {history.map((h, i) => (
                <tr key={i} className={cn(!h.enabled && "text-faint line-through")}>
                  <td className="px-4 py-1.5">{shortDate(h.effective_from)}</td>
                  <td className="px-2 py-1.5 capitalize">{h.day_type === "default" ? "Every day" : `${h.day_type} days`}</td>
                  <td className="px-2 py-1.5 text-right">{fmt(h.energy_kcal)}</td>
                  <td className="px-2 py-1.5 text-right">{fmt(h.protein_g)}</td>
                  <td className="px-2 py-1.5 text-right">{fmt(h.carbs_g)}</td>
                  <td className="px-4 py-1.5 text-right">{fmt(h.fat_g)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}

export function ScheduleSection() {
  const schedule = useSchedule();
  const qc = useQueryClient();
  const [d, setD] = useState<ScheduleDay[] | null>(null);
  useEffect(() => {
    if (schedule.data && !d) setD(schedule.data);
  }, [schedule.data, d]);
  const save = useMutation({
    mutationFn: (v: ScheduleDay[]) => api.put("/schedule", v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.schedule });
      qc.invalidateQueries({ queryKey: ["day"] });
      toast.success("Training days saved");
    },
  });
  if (!d) return <Skeleton className="h-20" />;
  return (
    <ScheduleEditor
      value={d}
      onChange={(v) => {
        setD(v);
        save.mutate(v);
      }}
    />
  );
}

export function MealCategoriesSection() {
  const cats = useMealCategories();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [name, setName] = useState("");
  const [time, setTime] = useState("");
  const done = () => qc.invalidateQueries({ queryKey: qk.mealCategories });
  const save = useMutation({
    mutationFn: () => (editing === "new" ? api.post("/meal-categories", { name, default_time: time || null }) : api.patch(`/meal-categories/${editing}`, { name, default_time: time || null })),
    onSuccess: () => {
      done();
      setEditing(null);
    },
  });
  const reorder = useMutation({ mutationFn: (ids: number[]) => api.put("/meal-categories/order", ids), onSuccess: done });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/meal-categories/${id}`), onSuccess: done });
  const list = cats.data ?? [];

  const form = (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Input aria-label="Meal name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sehri, Pre-workout" className="min-w-[10rem] flex-1" />
      <Input aria-label="Usual time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-32" />
      <Button size="sm" variant="primary" icon={<Check className="size-4" />} disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>
        Save
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
        Cancel
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-line overflow-hidden rounded-block border border-line bg-surface">
        {list.map((c, i) =>
          editing === c.id ? (
            <li key={c.id}>{form}</li>
          ) : (
            <li key={c.id} className="flex items-center gap-2 py-1.5 pl-4 pr-2">
              <span className="flex-1 text-sm font-semibold">
                {c.name}
                {c.default_time ? <span className="tnum ml-2 text-xs font-normal text-muted">{c.default_time.slice(0, 5)}</span> : null}
              </span>
              <IconBtn label={`Move ${c.name} up`} disabled={i === 0} onClick={() => { const ids = list.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; reorder.mutate(ids); }}>
                <ArrowUp className="size-4" />
              </IconBtn>
              <IconBtn label={`Move ${c.name} down`} disabled={i === list.length - 1} onClick={() => { const ids = list.map((x) => x.id); [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; reorder.mutate(ids); }}>
                <ArrowDown className="size-4" />
              </IconBtn>
              <IconBtn label={`Rename ${c.name}`} onClick={() => { setEditing(c.id); setName(c.name); setTime(c.default_time?.slice(0, 5) ?? ""); }}>
                <Pencil className="size-4" />
              </IconBtn>
              <IconBtn
                label={`Delete ${c.name}`}
                danger
                onClick={async () => {
                  if (await confirm({ title: `Delete ${c.name}?`, message: "Journal entries keep their food; they just won't be grouped under this meal.", confirmLabel: "Delete", destructive: true })) del.mutate(c.id);
                }}
              >
                <Trash2 className="size-4" />
              </IconBtn>
            </li>
          ),
        )}
        {editing === "new" ? <li>{form}</li> : null}
      </ul>
      {editing === null ? (
        <Button size="sm" variant="quiet" icon={<Plus className="size-4" />} className="self-start" onClick={() => { setEditing("new"); setName(""); setTime(""); }}>
          Add meal
        </Button>
      ) : null}
    </div>
  );
}

export function FoodCategoriesSection() {
  const cats = useFoodCategories();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const done = () => {
    qc.invalidateQueries({ queryKey: qk.foodCategories });
    setName("");
  };
  const add = useMutation({ mutationFn: () => api.post("/food-categories", { name: name.trim() }), onSuccess: done });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/food-categories/${id}`), onSuccess: done });
  const mine = (cats.data ?? []).filter((c) => !c.is_system);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {(cats.data ?? []).filter((c) => c.is_system).map((c) => (
          <span key={c.id} className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-xs text-ink-2">
            {c.name}
          </span>
        ))}
        {mine.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-2.5 pr-1 text-xs font-semibold text-accent">
            {c.name}
            <button aria-label={`Delete ${c.name}`} onClick={() => del.mutate(c.id)} className="grid size-5 place-items-center rounded-full hover:bg-accent/15">
              <Trash2 className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) add.mutate();
        }}
      >
        <Input aria-label="New category" value={name} onChange={(e) => setName(e.target.value)} placeholder="Add your own category" className="max-w-xs" />
        <Button type="submit" variant="secondary" disabled={!name.trim()} loading={add.isPending}>
          Add
        </Button>
      </form>
    </div>
  );
}

const ACCENTS = [
  { name: "Herb", hex: "#1F7A55" },
  { name: "Lagoon", hex: "#11706F" },
  { name: "Ocean", hex: "#2459A8" },
  { name: "Plum", hex: "#7A3E8F" },
  { name: "Clay", hex: "#A4512A" },
  { name: "Graphite", hex: "#2F3A35" },
];

export function AppearanceSection() {
  const { prefs, preview } = useTheme();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (p: Partial<Preferences>) => api.patch<Preferences>("/preferences", p),
    onSuccess: (p) => {
      qc.setQueryData(qk.me, (me: unknown) => (me && typeof me === "object" ? { ...me, preferences: p } : me));
      preview(null);
    },
    onError: (e) => {
      preview(null);
      toast.error(errorMessage(e));
    },
  });
  const set = (p: Partial<Preferences>) => {
    preview({ ...p });
    save.mutate(p);
  };
  return (
    <div className="flex flex-col gap-6">
      <Field label="Theme">
        <Segmented
          label="Theme"
          value={prefs.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { value: "system", label: "Match device" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          className="self-start"
        />
      </Field>
      <fieldset>
        <legend className="mb-2 text-xs font-semibold text-ink-2">Accent colour</legend>
        <div className="flex flex-wrap items-center gap-2">
          {ACCENTS.map((a) => {
            const on = prefs.accent.toLowerCase() === a.hex.toLowerCase();
            return (
              <button
                key={a.hex}
                aria-pressed={on}
                aria-label={a.name}
                title={a.name}
                onClick={() => set({ accent: a.hex })}
                className={cn("grid size-9 place-items-center rounded-full ring-offset-2 ring-offset-paper transition-shadow", on && "ring-2 ring-ink")}
                style={{ background: a.hex }}
              >
                {on ? <Check className="size-4 text-white" strokeWidth={3} /> : null}
              </button>
            );
          })}
          <label className="ml-1 flex items-center gap-2 text-xs text-muted">
            <input type="color" value={prefs.accent} onChange={(e) => preview({ accent: e.target.value })} onBlur={(e) => set({ accent: e.target.value })} className="size-9 cursor-pointer rounded-full border border-line bg-transparent" aria-label="Custom accent colour" />
            Custom
          </label>
        </div>
        <p className="mt-2 text-2xs text-muted">Nutrient colours stay fixed so charts read the same everywhere.</p>
      </fieldset>
      <Field label="Typeface">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(FONT_STACKS) as (keyof typeof FONT_STACKS)[]).map((k) => (
            <button
              key={k}
              aria-pressed={prefs.font === k}
              onClick={() => set({ font: k })}
              className={cn("rounded-block border px-3 py-3 text-left transition-colors", prefs.font === k ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}
              style={{ fontFamily: FONT_STACKS[k].stack }}
            >
              <span className="block text-lg font-bold">Aa 1,240</span>
              <span className="block text-xs text-muted">{FONT_STACKS[k].label}</span>
            </button>
          ))}
        </div>
      </Field>
      <Field label="Density">
        <Segmented
          label="Density"
          value={prefs.density}
          onChange={(v) => set({ density: v })}
          options={[
            { value: "comfortable", label: "Comfortable" },
            { value: "compact", label: "Compact" },
          ]}
          className="self-start"
        />
      </Field>
    </div>
  );
}

export function DataSection() {
  const confirm = useConfirm();
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const importer = useMutation({
    mutationFn: async (f: File) => {
      const text = await f.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error("That file isn't valid JSON. Use a NutriLoop JSON export.");
      }
      return api.post<{ imported: Record<string, number> }>("/data/import", payload);
    },
    onSuccess: (r) => {
      qc.invalidateQueries();
      const parts = Object.entries(r.imported).filter(([, v]) => v).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`);
      toast.success("Import finished", { description: parts.join(", ") || "Nothing new to import." });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reset = useMutation({
    mutationFn: (scope: "journal" | "all") => api.post("/data/reset", { scope, confirm: "RESET" }),
    onSuccess: (_d, scope) => {
      qc.invalidateQueries();
      toast(scope === "all" ? "Everything was reset" : "Journal cleared");
    },
  });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <a href="/api/data/export.json" download>
          <Button variant="secondary" icon={<Download className="size-4" />}>
            Export everything (JSON)
          </Button>
        </a>
        <a href="/api/data/export.zip" download>
          <Button variant="secondary" icon={<Download className="size-4" />}>
            Export tables (CSV)
          </Button>
        </a>
        <Button variant="secondary" icon={<Upload className="size-4" />} loading={importer.isPending} onClick={() => file.current?.click()}>
          Import JSON
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importer.mutate(f);
            e.target.value = "";
          }}
        />
      </div>
      <p className="-mt-3 text-xs text-muted">JSON exports can be imported back. Importing adds to what you have and never overwrites built-in foods.</p>
      <div className="rounded-block border border-over/30 bg-over-soft p-4">
        <p className="text-sm font-bold text-over">Danger zone</p>
        <p className="mt-1 text-xs text-ink-2">Export first — these can&apos;t be undone.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              if (await confirm({ title: "Clear your journal?", message: "Deletes all food entries, weigh-ins and day changes. Plans, foods, recipes and settings stay.", confirmLabel: "Clear journal", destructive: true, typeToConfirm: "RESET" })) reset.mutate("journal");
            }}
          >
            Clear journal
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (await confirm({ title: "Reset everything?", message: "Deletes your journal, plans, foods, recipes, saved meals, targets and profile. You'll start onboarding again.", confirmLabel: "Reset everything", destructive: true, typeToConfirm: "RESET" })) reset.mutate("all");
            }}
          >
            Reset everything
          </Button>
        </div>
      </div>
    </div>
  );
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn("grid size-8 place-items-center rounded-full text-muted transition-colors disabled:opacity-30", danger ? "hover:bg-over-soft hover:text-over" : "hover:bg-ink/[0.06] hover:text-ink")}>
      {children}
    </button>
  );
}
