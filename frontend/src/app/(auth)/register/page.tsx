"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api, tokens } from "@/lib/api";
import { errorText } from "@/lib/queries";

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState({ display_name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pwShort = f.password.length > 0 && f.password.length < 8;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password.length < 8) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ access_token: string; refresh_token: string }>("/auth/register", { method: "POST", json: f });
      tokens.set(r.access_token, r.refresh_token);
      router.replace("/onboarding");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div>
        <h2 className="display text-[36px] font-normal tracking-[-0.045em] leading-none">Create your account</h2>
        <p className="text-[14px] text-ink-3 mt-2.5">Your data stays in your own NutriLoop database.</p>
      </div>
      <Field label="Name" htmlFor="name"><Input id="name" autoComplete="name" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} autoFocus /></Field>
      <Field label="Email" htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Password" htmlFor="pw" hint="At least 8 characters." error={pwShort ? "At least 8 characters" : error}>
        <Input id="pw" type="password" autoComplete="new-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} invalid={pwShort || !!error} />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full mt-2">Create account</Button>
      <p className="text-[13px] text-ink-3">Already have one? <Link href="/login" className="text-ink underline underline-offset-4 decoration-line-strong hover:decoration-ink">Sign in</Link></p>
    </form>
  );
}
