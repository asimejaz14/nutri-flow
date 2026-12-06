"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { applyTheme } from "@/components/app/theme";
import { QuickLogProvider } from "@/components/app/quick-log-context";
import { AppShell } from "@/components/app/shell";
import { LogoMark } from "@/components/app/logo";
import { QuickLogSheet } from "@/components/food/quick-log";
import { tokens } from "@/lib/api";
import { useProfile } from "@/lib/queries";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!tokens.access) router.replace("/login");
    else setAuthed(true);
  }, [router]);
  const profile = useProfile();
  useEffect(() => {
    if (profile.data) {
      applyTheme(profile.data.theme_prefs ?? {});
      if (!profile.data.onboarding_complete) router.replace("/onboarding");
    }
  }, [profile.data, router]);

  if (!authed || !profile.data) {
    return (
      <div className="min-h-dvh grid place-items-center">
        <div className="flex flex-col items-center gap-3 text-ink-3 text-[13px]">
          <LogoMark size={32} />
          {profile.isError ? <span>{(profile.error as Error).message}</span> : <span className="sr-only">Loading</span>}
        </div>
      </div>
    );
  }
  return (
    <QuickLogProvider>
      <AppShell name={profile.data.display_name}>{children}</AppShell>
      <QuickLogSheet />
    </QuickLogProvider>
  );
}
