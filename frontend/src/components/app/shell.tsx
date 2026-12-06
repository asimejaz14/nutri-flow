"use client";
import {
  BookOpenText, CalendarDots, ChartLineUp, CookingPot, DotsThreeOutline, GearSix, Plus, SunHorizon, Carrot, MagnifyingGlass,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/sheet";
import { t } from "@/lib/motion";
import { LogoMark, Wordmark } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { useQuickLog } from "./quick-log-context";

const NAV = [
  { href: "/today", label: "Today", icon: SunHorizon },
  { href: "/journal", label: "Journal", icon: BookOpenText },
  { href: "/plans", label: "Plans", icon: CalendarDots },
  { href: "/foods", label: "Foods", icon: Carrot },
  { href: "/recipes", label: "Recipes", icon: CookingPot },
  { href: "/progress", label: "Progress", icon: ChartLineUp },
];
const MORE = ["/foods", "/recipes", "/progress", "/settings"];

function initials(name?: string) {
  if (!name) return "N";
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export function AppShell({ children, name }: { children: React.ReactNode; name?: string }) {
  const path = usePathname();
  const router = useRouter();
  const ql = useQuickLog();
  const [more, setMore] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const isActive = (href: string) => path === href || path.startsWith(href + "/") || (href === "/recipes" && path.startsWith("/meals"));

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ql.open({ mode: "search" });
      } else if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && !target.isContentEditable) {
        e.preventDefault();
        ql.open({ mode: "search" });
      }
    };
    const s = () => setScrolled(window.scrollY > 8);
    // Pointer-following light on .lift cards (one delegated listener; CSS does the drawing).
    const light = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".lift");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", light, { passive: true });
    window.addEventListener("keydown", k);
    window.addEventListener("scroll", s, { passive: true });
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("scroll", s); window.removeEventListener("pointermove", light); };
  }, [ql]);

  return (
    <div className="min-h-dvh canvas-glow">
      {/* Top bar */}
      <header className={cn("sticky top-0 transition-[background-color,box-shadow,backdrop-filter] duration-200", scrolled ? "bg-[color-mix(in_oklch,var(--bg)_82%,transparent)] backdrop-blur-xl shadow-[0_1px_0_var(--line)]" : "")}
        style={{ zIndex: 30 }}>
        <div className="max-w-[1320px] mx-auto px-4 md:px-8 h-16 md:h-[76px] flex items-center gap-4">
          <Link href="/today" className="flex items-center gap-2.5 shrink-0" aria-label="NutriLoop home">
            <LogoMark size={32} />
            <Wordmark className="text-[17px] hidden sm:inline" />
          </Link>

          <nav aria-label="Primary" className="hidden lg:flex mx-auto items-center gap-0.5 p-1 rounded-full bg-ink shadow-[var(--shadow-float)]">
            {NAV.map((n) => {
              const active = isActive(n.href);
              return (
                <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                  className={cn("relative h-9 px-4 rounded-full text-[13px] font-semibold flex items-center gap-2 transition-colors duration-150",
                    active ? "text-accent-ink" : "text-on-ink/60 hover:text-on-ink")}>
                  {active && <motion.span layoutId="top-nav" transition={t.layout} className="absolute inset-0 rounded-full bg-accent" />}
                  <n.icon size={16} weight={active ? "fill" : "bold"} className="relative z-10" />
                  <span className="relative z-10">{n.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto lg:ml-0 flex items-center gap-2">
            <button onClick={() => ql.open({ mode: "search" })}
              className="pressable hidden xl:flex items-center gap-2.5 h-10 pl-3.5 pr-2 rounded-full bg-surface shadow-[var(--shadow-1)] ring-1 ring-line text-[13px] text-ink-3 hover:text-ink-2 w-[240px]">
              <MagnifyingGlass size={16} weight="bold" />
              Search foods…
              <kbd className="ml-auto num text-[10.5px] font-bold px-1.5 h-6 grid place-items-center rounded-full bg-surface-2 text-ink-3">/</kbd>
            </button>
            <button onClick={() => ql.open({ mode: "search" })} aria-label="Search foods" title="Search foods ( / )"
              className="pressable hidden md:grid xl:hidden size-10 place-items-center rounded-full bg-surface text-ink-2 shadow-[var(--shadow-1)] ring-1 ring-line hover:text-ink hover:ring-line-strong">
              <MagnifyingGlass size={17} weight="bold" />
            </button>
            <button onClick={() => ql.open({ mode: "search" })} aria-label="Log food"
              className="pressable size-10 rounded-full bg-accent text-accent-ink grid place-items-center shadow-[var(--shadow-1),var(--highlight)] hover:bg-accent-strong">
              <Plus size={18} weight="bold" />
            </button>
            <ThemeToggle />
            <Link href="/settings" aria-label="Settings" className={cn("pressable size-10 rounded-full grid place-items-center text-[13px] font-bold display tracking-normal ring-2 transition-colors",
              isActive("/settings") ? "bg-ink text-on-ink ring-accent" : "bg-surface text-ink ring-transparent shadow-[var(--shadow-1)] hover:ring-line-strong")}>
              {initials(name)}
            </Link>
          </div>
        </div>
        {/* tablet nav */}
        <nav aria-label="Primary" className="hidden md:flex lg:hidden max-w-[1320px] mx-auto px-8 pb-3 gap-1 overflow-x-auto scrollbar-none">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={cn("h-9 px-4 rounded-full text-[13px] font-semibold flex items-center gap-2 shrink-0",
              isActive(n.href) ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-surface")}>
              <n.icon size={15} weight="bold" />{n.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="min-w-0 pb-32 md:pb-16">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={path.split("/").slice(0, 2).join("/")} initial={{ opacity: 0, y: 6, filter: "blur(2px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={t.base}>
            {children}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile floating tab bar */}
      <nav aria-label="Primary" className="md:hidden fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))]" style={{ zIndex: 30 }}>
        <div className="flex items-center justify-between gap-1 h-[64px] px-2 rounded-full bg-ink shadow-[var(--shadow-float)]">
          {[NAV[0], NAV[1]].map((n) => <TabItem key={n.href} {...n} active={isActive(n.href)} />)}
          <button aria-label="Log food" onClick={() => ql.open({ mode: "search" })}
            className="pressable size-12 shrink-0 rounded-full bg-accent text-accent-ink grid place-items-center shadow-[var(--highlight)]">
            <Plus size={22} weight="bold" />
          </button>
          <TabItem {...NAV[2]} active={isActive(NAV[2].href)} />
          <button onClick={() => setMore(true)} aria-label="More"
            className={cn("relative h-12 rounded-full flex items-center justify-center gap-2 px-3.5 text-[12.5px] font-bold", MORE.some(isActive) ? "text-accent-ink" : "text-on-ink/60")}>
            {MORE.some(isActive) && <motion.span layoutId="tab-active" transition={t.layout} className="absolute inset-0 rounded-full bg-accent" />}
            <DotsThreeOutline size={20} weight="fill" className="relative z-10" />
          </button>
        </div>
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          {[NAV[3], NAV[4], NAV[5], { href: "/settings", label: "Settings", icon: GearSix }].map((n) => (
            <button key={n.href} onClick={() => { setMore(false); router.push(n.href); }}
              className="pressable rounded-[var(--radius-lg)] bg-surface-2 p-4 flex flex-col items-start gap-6 text-left hover:bg-surface-3">
              <span className="size-10 rounded-full bg-surface grid place-items-center shadow-[var(--shadow-1)]"><n.icon size={20} weight="duotone" /></span>
              <span className="text-[15px] font-semibold">{n.label}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

function TabItem({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof SunHorizon; active: boolean }) {
  return (
    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined}
      className={cn("relative h-12 rounded-full flex items-center justify-center gap-2 px-3.5 text-[12.5px] font-bold transition-colors", active ? "text-accent-ink" : "text-on-ink/60")}>
      {active && <motion.span layoutId="tab-active" transition={t.layout} className="absolute inset-0 rounded-full bg-accent" />}
      <Icon size={20} weight={active ? "fill" : "bold"} className="relative z-10" />
      {active && <span className="relative z-10">{label}</span>}
    </Link>
  );
}

/** Page header: oversized display title with an optional eyebrow and actions. */
export function PageHeader({ title, eyebrow, actions, children, subtitle }: { title: React.ReactNode; eyebrow?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; subtitle?: React.ReactNode }) {
  return (
    <header className="px-4 md:px-8 pt-4 md:pt-8 pb-6 max-w-[1320px] mx-auto">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          {eyebrow && <div className="label-caps mb-2.5">{eyebrow}</div>}
          <h1 className="display text-[34px] md:text-[48px] leading-[1.02] font-normal tracking-[-0.045em] text-ink">{title}</h1>
          {subtitle && <p className="text-[14px] text-ink-3 mt-2 max-w-[62ch] leading-relaxed">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("px-4 md:px-8 max-w-[1320px] mx-auto", className)}>{children}</div>;
}
