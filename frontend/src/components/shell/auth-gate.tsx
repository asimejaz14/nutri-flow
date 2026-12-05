"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useMe } from "@/lib/queries";

export function AuthGate({ children, requireOnboarded = true }: { children: React.ReactNode; requireOnboarded?: boolean }) {
  const { data: me, isPending, isError } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();

  useEffect(() => {
    const onUnauthorized = () => {
      qc.clear();
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    };
    window.addEventListener("nutriloop:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nutriloop:unauthorized", onUnauthorized);
  }, [qc, router, pathname]);

  useEffect(() => {
    if (isError) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (me && requireOnboarded && !me.onboarded) router.replace("/onboarding");
  }, [isError, me, requireOnboarded, router, pathname]);

  if (isPending || isError || (requireOnboarded && me && !me.onboarded)) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted" aria-busy>
        <Spinner className="size-5" />
      </div>
    );
  }
  return <>{children}</>;
}
