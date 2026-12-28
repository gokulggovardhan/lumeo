"use client";

import Link from "next/link";
import { useEffect } from "react";
import { captureClientError } from "@/lib/errors/client";

export default function ProtectedAdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    void captureClientError({
      message: "Protected admin route render failure",
      source: "error_boundary",
      component: "ProtectedAdminErrorBoundary",
      severity: "high",
    });
    if (process.env.NODE_ENV === "development") console.error("Protected admin route error", error);
  }, [error]);

  return (
    <section role="alert" aria-labelledby="protected-admin-error-title" className="mx-auto w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-8 text-center">
      <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[var(--text-accent)]">Lumeo Admin</p>
      <h1 id="protected-admin-error-title" className="mt-4 text-3xl font-semibold">This admin page could not load.</h1>
      <p className="mt-4 leading-relaxed text-[var(--text-muted)]">Retry the page. If your administrator session has expired, sign in again. No administrator access is granted by this error screen.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--action-primary)] px-5 py-3 font-semibold text-[var(--text-on-accent)] hover:bg-[var(--action-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Try again</button>
        <Link href="/admin/login" className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-5 py-3 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Admin sign in</Link>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-5 py-3 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Public site</Link>
      </div>
    </section>
  );
}
