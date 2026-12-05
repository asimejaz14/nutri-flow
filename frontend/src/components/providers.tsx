"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useState } from "react";
import { Toaster, toast } from "sonner";
import { errorMessage } from "@/lib/api";
import { ConfirmProvider } from "./ui/confirm";
import { ThemeProvider } from "./theme";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: (n, e) => n < 1 && !(e as { status?: number }).status },
        },
        mutationCache: new MutationCache({
          onError: (e, _v, _c, m) => {
            if (!m.options.onError) toast.error(errorMessage(e));
          },
        }),
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
          <Toaster
            position="bottom-center"
            offset={88}
            toastOptions={{
              classNames: {
                toast: "!rounded-[12px] !border !border-line !bg-surface !text-ink !shadow-float !font-sans",
                description: "!text-muted",
                actionButton: "!bg-accent !text-accent-ink !font-semibold",
              },
            }}
          />
        </ThemeProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
