"use client";

import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarDays, ChefHat, LineChart, LogOut, MoreHorizontal, NotebookPen, Plus, Settings, Sun, Wheat } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useLogSheet } from "@/components/log/log-provider";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { useMe } from "@/lib/queries";

const NAV = [
  { href: "/", label: "Today", icon: Sun },
  { href: "/journal", label: "Journal", icon: NotebookPen },
  { href: "/plans", label: "Plans", icon: CalendarDays },
  { href: "/foods", label: "Foods", icon: Wheat },
  { href: "/recipes", label: "Recipes & meals", icon: ChefHat },
  { href: "/progress", label: "Progress", icon: LineChart },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_MAIN = ["/", "/plans", "/foods"];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" || pathname.startsWith("/day") : pathname.startsWith(href);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { openLog } = useLogSheet();
  const [more, setMore] = useState(false);
  const signOut = useSignOut();
  const { data: me } = useMe();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-3 py-5 lg:flex">
        <Link href="/" className="mb-6 flex items-center gap-2 px-3 font-extrabold tracking-tight">
          <LogoMark />
          NutriLoop
        </Link>
        <button
          onClick={() => openLog()}
          className="mb-5 flex h-10 items-center gap-2 rounded-ctl bg-accent px-3 text-sm font-semibold text-accent-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(0_0_0/0.12)] transition-[filter] hover:brightness-105"
        >
          <Plus className="size-4" strokeWidth={2.5} />
          Log food
          <kbd className="ml-auto rounded-[5px] bg-black/15 px-1.5 text-2xs font-semibold opacity-80">L</kbd>
        </button>
        <nav className="flex flex-col gap-0.5" aria-label="Main">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-9 items-center gap-3 rounded-ctl px-3 text-sm font-medium transition-colors",
                  active ? "text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink",
                )}
              >
                {active ? <motion.span layoutId="rail-active" transition={spring} className="absolute inset-0 rounded-ctl bg-surface shadow-raise ring-1 ring-line" /> : null}
                <item.icon className="relative size-[18px]" strokeWidth={active ? 2.2 : 1.8} />
                <span className="relative">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex items-center gap-2 px-3 pt-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">
            {(me?.name || me?.email || "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{me?.name || me?.email}</span>
          <button onClick={signOut} aria-label="Sign out" title="Sign out" className="grid size-8 place-items-center rounded-ctl text-muted hover:bg-ink/[0.05] hover:text-ink">
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>

      <div className="min-w-0 pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-0">{children}</div>

      {/* Mobile tab bar */}
      <nav
        aria-label="Main"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/90 backdrop-blur-xl backdrop-saturate-150 lg:hidden"
      >
        <div className="mx-auto grid h-[64px] max-w-lg grid-cols-5 items-center px-2">
          <TabLink href="/" label="Today" icon={Sun} active={isActive(pathname, "/")} />
          <TabLink href="/plans" label="Plans" icon={CalendarDays} active={isActive(pathname, "/plans")} />
          <div className="flex justify-center">
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={spring}
              onClick={() => openLog()}
              aria-label="Log food"
              className="grid size-[52px] -translate-y-3 place-items-center rounded-full bg-accent text-accent-ink shadow-float ring-4 ring-paper"
            >
              <Plus className="size-6" strokeWidth={2.5} />
            </motion.button>
          </div>
          <TabLink href="/foods" label="Foods" icon={Wheat} active={isActive(pathname, "/foods")} />
          <button
            onClick={() => setMore(true)}
            className={cn(
              "flex flex-col items-center gap-1 text-2xs font-semibold",
              !MOBILE_MAIN.some((h) => isActive(pathname, h)) ? "text-ink" : "text-muted",
            )}
          >
            <MoreHorizontal className="size-[22px]" />
            More
          </button>
        </div>
      </nav>

      <Sheet open={more} onOpenChange={setMore} title="More" size="sm">
        <div className="grid gap-1 pb-2">
          {[
            { href: "/journal", label: "Journal", icon: NotebookPen },
            { href: "/recipes", label: "Recipes & saved meals", icon: ChefHat },
            { href: "/progress", label: "Progress", icon: LineChart },
            { href: "/settings", label: "Settings", icon: Settings },
            { href: "/settings#data", label: "Export & import", icon: BookOpen },
          ].map((i) => (
            <Link
              key={i.href}
              href={i.href}
              onClick={() => setMore(false)}
              className="flex h-12 items-center gap-3 rounded-ctl px-3 text-base font-medium hover:bg-ink/[0.04]"
            >
              <i.icon className="size-5 text-muted" />
              {i.label}
            </Link>
          ))}
          <button onClick={signOut} className="flex h-12 items-center gap-3 rounded-ctl px-3 text-base font-medium text-over hover:bg-over-soft">
            <LogOut className="size-5" />
            Sign out
          </button>
        </div>
      </Sheet>
    </div>
  );
}

function TabLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Sun; active: boolean }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex flex-col items-center gap-1 text-2xs font-semibold transition-colors", active ? "text-ink" : "text-muted")}>
      <Icon className="size-[22px]" strokeWidth={active ? 2.2 : 1.8} />
      {label}
    </Link>
  );
}

function useSignOut() {
  const router = useRouter();
  const qc = useQueryClient();
  return async () => {
    await api.post("/auth/logout").catch(() => undefined);
    qc.clear();
    router.replace("/login");
  };
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6 text-accent", className)} aria-hidden>
      <path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M12 7.5a4.5 4.5 0 1 0 4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity=".45" />
    </svg>
  );
}
