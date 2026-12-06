/** NutriLoop mark: an open loop on an ink disc — the plan bending back to meet the day. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden>
      <circle cx="16" cy="16" r="16" fill="var(--ink)" />
      <path d="M16 7.6a8.4 8.4 0 1 0 8.4 8.4" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 12.2a3.8 3.8 0 1 0 3.8 3.8" fill="none" stroke="var(--on-ink)" strokeOpacity="0.85" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="24.4" cy="16" r="2" fill="var(--accent)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={`display tracking-[-0.03em] ${className ?? ""}`}>
      <span className="font-semibold">nutri</span>
      <span className="font-light text-ink-3">loop</span>
    </span>
  );
}
