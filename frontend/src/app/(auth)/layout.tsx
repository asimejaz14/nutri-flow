import { LogoMark, Wordmark } from "@/components/app/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.1fr_1fr] canvas-glow">
      <section className="hidden lg:flex m-3 rounded-[32px] bg-ink text-on-ink flex-col justify-between p-12 relative overflow-hidden">
        <div aria-hidden className="absolute -right-40 -top-40 size-[520px] rounded-full border-[56px] border-accent/15" />
        <div aria-hidden className="absolute -right-16 -top-16 size-[280px] rounded-full border-[28px] border-accent/25" />
        <div className="flex items-center gap-2.5 relative">
          <LogoMark size={34} />
          <span className="display text-[18px] tracking-[-0.03em]"><span className="font-semibold">nutri</span><span className="font-light text-on-ink/50">loop</span></span>
        </div>
        <div className="relative max-w-[520px]">
          <p className="label-caps !text-accent mb-5">Nutrition that adapts to you</p>
          <h1 className="display text-[58px] leading-[0.98] font-light tracking-[-0.05em]">
            Plan the day.<br />Eat the day.<br /><span className="text-on-ink/40">Let the rest adjust.</span>
          </h1>
          <p className="mt-6 text-[15px] text-on-ink/60 leading-relaxed max-w-[44ch]">
            Your own food library, your plan, and an honest record of what you actually ate — kept separate, so nothing is ever silently rewritten.
          </p>
        </div>
        <AuthFigure />
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-2.5 mb-12"><LogoMark size={32} /><Wordmark className="text-[18px]" /></div>
          {children}
        </div>
      </section>
    </div>
  );
}

/** Illustrative snapshot of the Today hero (static, decorative). */
function AuthFigure() {
  return (
    <div aria-hidden className="relative rounded-[24px] bg-surface text-ink p-6 max-w-[440px] shadow-[var(--shadow-overlay)]">
      <div className="flex items-start gap-2">
        <span className="display text-[72px] leading-[0.85] font-extralight tracking-[-0.06em]">1,240</span>
        <span className="pt-1 leading-none"><span className="display block text-[15px] font-semibold">KCAL</span><span className="label-caps">remaining</span></span>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {[["Protein", "112", "var(--protein-tint)"], ["Carbs", "164", "var(--carbs-tint)"], ["Fat", "41", "var(--fat-tint)"]].map(([l, v, bg]) => (
          <div key={l} className="rounded-[16px] p-3" style={{ background: bg }}>
            <div className="text-[11px] font-bold text-ink-2">{l}</div>
            <div className="display text-[22px] font-light">{v}<span className="text-[11px] text-ink-3 font-bold ml-0.5">g</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
