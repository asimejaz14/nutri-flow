"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api, errorMessage } from "@/lib/api";
import { qk } from "@/lib/queries";
import type { Me } from "@/lib/types";

export default function RegisterPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.password.length < 8) return setError("Use at least 8 characters for your password.");
    setBusy(true);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const me = await api.post<Me>("/auth/register", { ...form, timezone });
      qc.setQueryData(qk.me, me);
      router.replace("/onboarding");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">Create your account</h1>
        <p className="mt-1 text-sm text-muted">Takes a minute. You&apos;ll set your targets next.</p>
      </div>
      <Field label="Name">
        <Input autoComplete="given-name" value={form.name} onChange={set("name")} autoFocus />
      </Field>
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
      </Field>
      <Field label="Password" hint="At least 8 characters with a mix of letters and numbers, or 12+ characters.">
        <Input type="password" autoComplete="new-password" required value={form.password} onChange={set("password")} />
      </Field>
      {error ? (
        <p role="alert" className="rounded-ctl bg-over-soft px-3 py-2 text-xs font-medium text-over">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
        Create account
      </Button>
      <p className="text-sm text-muted">
        Already have one?{" "}
        <Link href="/login" className="font-semibold text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
