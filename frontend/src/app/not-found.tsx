import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm">
        <p className="text-sm font-semibold text-muted">Not found</p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight">This page doesn&apos;t exist.</h1>
        <p className="mt-2 text-sm text-muted">The link may be old, or the item was deleted.</p>
        <Link href="/" className="mt-5 inline-flex h-10 items-center rounded-ctl bg-accent px-4 text-sm font-semibold text-accent-ink">
          Go to today
        </Link>
      </div>
    </main>
  );
}
