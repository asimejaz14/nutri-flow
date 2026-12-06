"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useState } from "react";
import { Toaster } from "sonner";
import { ConfirmProvider } from "./ui/dialog";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 1 && !(e as { status?: number })?.status },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ConfirmProvider>{children}</ConfirmProvider>
        <Toaster
          position="bottom-center"
          offset={88}
          mobileOffset={{ bottom: 92 }}
          toastOptions={{
            classNames: {
              toast: "!bg-[var(--ink)] !text-[var(--bg)] !border-0 !rounded-[12px] !shadow-[var(--shadow-overlay)] !font-sans !text-[13px]",
              description: "!text-[color-mix(in_oklch,var(--bg)_70%,transparent)]",
              actionButton: "!bg-[var(--accent)] !text-[var(--accent-ink)] !rounded-[7px]",
            },
          }}
        />
      </MotionConfig>
    </QueryClientProvider>
  );
}
