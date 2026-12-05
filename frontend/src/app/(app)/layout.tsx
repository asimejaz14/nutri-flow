import { AppShell } from "@/components/shell/app-shell";
import { AuthGate } from "@/components/shell/auth-gate";
import { LogProvider } from "@/components/log/log-provider";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <LogProvider>
        <AppShell>{children}</AppShell>
      </LogProvider>
    </AuthGate>
  );
}
