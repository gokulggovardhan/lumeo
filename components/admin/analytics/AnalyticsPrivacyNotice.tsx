export function AnalyticsPrivacyNotice() {
  return (
    <details className="rounded-2xl border border-[#1E6B4A]/24 bg-[#1E6B4A]/10 px-4 py-3 text-sm text-[var(--text-success)]">
      <summary className="min-h-11 cursor-pointer content-center font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--lumeo-aura-rgb),0.2)]">
        Privacy: approximate place only. No IP, documents or emails stored.
      </summary>
      <p className="mt-1 leading-6 text-[var(--text-secondary)]">
        Verified analytics uses random first-party visitor/session tokens whose
        stored database identifiers are server-derived pseudonyms. Approximate
        city, region, and country come from Cloudflare request metadata when
        available. Lumeo does not store raw IP addresses, precise coordinates,
        documents, filenames, exact file sizes, emails, authenticated user IDs,
        or full user-agent strings in product analytics.
      </p>
    </details>
  );
}
