import { AuthAside } from "@/components/shell/auth-aside";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2 font-extrabold tracking-tight">
          <Mark />
          NutriLoop
        </div>
        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[380px] py-12">{children}</div>
        </div>
        <p className="text-2xs text-faint">Your data stays on this server. No trackers, no third-party services.</p>
      </main>
      <AuthAside />
    </div>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-accent" aria-hidden>
      <path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M12 7.5a4.5 4.5 0 1 0 4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity=".45" />
    </svg>
  );
}
