"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api, tokens } from "@/lib/api";
import { errorText } from "@/lib/queries";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ access_token: string; refresh_token: string }>("/auth/login", { method: "POST", json: { email, password } });
      tokens.set(r.access_token, r.refresh_token);
      router.replace("/today");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div>
        <h2 className="display text-[36px] font-normal tracking-[-0.045em] leading-none">Welcome back</h2>
        <p className="text-[14px] text-ink-3 mt-2.5">Sign in to your NutriLoop.</p>
      </div>
      <Field label="Email" htmlFor="email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
      <Field label="Password" htmlFor="password" error={error}><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!error} /></Field>
      <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full mt-2">Sign in</Button>
      <p className="text-[13px] text-ink-3">New here? <Link href="/register" className="text-ink underline underline-offset-4 decoration-line-strong hover:decoration-ink">Create an account</Link></p>
    </form>
  );
}
