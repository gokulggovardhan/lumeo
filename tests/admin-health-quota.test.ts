import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

// Admin C quota/health guard: free-tier visibility must stay honest.
// Live provider usage is not readable from the console, so the Health
// page links to the provider dashboards and shows real stored-row
// counts only. No quota figure may ever be derived from row counts.
test("Health quota card links to provider dashboards and claims no quota figure", () => {
  const page = read("app/admin/(protected)/health/page.tsx");
  const health = read("lib/admin/health.ts");
  const combined = `${page}\n${health}`;

  assert.ok(page.includes("Free-tier headroom"), "quota card missing");
  assert.ok(
    page.includes("not readable from this console"),
    "card must state live usage is not readable here",
  );
  assert.ok(
    page.includes("growth indicator, not quota usage"),
    "row counts must be labelled as a growth indicator, not quota",
  );
  for (const href of [
    "https://dash.cloudflare.com/",
    "https://supabase.com/dashboard",
    "https://github.com/gokulggovardhan/lumeo/actions",
  ]) {
    assert.ok(page.includes(href), `dashboard link missing: ${href}`);
  }
  assert.ok(page.includes('target="_blank"'), "dashboard links must open externally");
  assert.ok(page.includes('rel="noreferrer"'), "dashboard links must not leak referrer");
  assert.ok(page.includes("min-h-11"), "dashboard links must keep 44px touch targets");

  // Honesty pins: no fabricated quota/headroom/usage percentage, bar or
  // remaining-allowance figure anywhere in the reader or the page.
  assert.ok(!/(quota|headroom|usage)[^"\n]*%/i.test(combined), "fabricated quota percentage");
  assert.ok(!/%[^"\n]*(quota|headroom|used|remaining)/i.test(combined), "fabricated usage percentage");
  assert.ok(!/remaining/i.test(combined), "fabricated remaining-allowance figure");
  assert.ok(!/progress/i.test(page), "fabricated quota progress bar");

  // Page-load only: no polling, no client fetch loop, zero KV writes.
  assert.ok(page.includes('dynamic = "force-dynamic"'), "health must stay page-load fresh");
  assert.ok(!/setInterval|setTimeout/.test(combined), "quota card must not poll");
  assert.ok(!/VINEXT_KV|\.put\(/.test(combined), "quota card must spend zero KV puts");
});

test("Quota row counts are real head counts and unavailable is never zero", () => {
  const health = read("lib/admin/health.ts");
  const page = read("app/admin/(protected)/health/page.tsx");

  for (const table of ["audit_logs", "error_logs", "feedback_queries"]) {
    assert.ok(health.includes(`table: "${table}"`), `row count missing: ${table}`);
  }
  // analytics_events has no admin direct-select grant (RPC aggregates
  // only); a direct count would not be a real number.
  assert.ok(!health.includes('from("analytics_events")'), "analytics_events direct count is not readable");
  assert.ok(!health.includes('table: "analytics_events"'), "analytics_events direct count is not readable");

  assert.ok(health.includes('{ count: "exact", head: true }'), "counts must be exact head counts");
  assert.ok(health.includes("count: error ? null : count"), "failed count must be null, not zero");
  assert.ok(page.includes('row.count === null ? "Unavailable"'), "null count must render Unavailable");

  // Audit-reader health + latest-audit liveness, empty distinct from down.
  assert.ok(health.includes('name: "Audit log"'), "audit reader health check missing");
  assert.ok(health.includes('href: "/admin/audit"'), "audit check must link to the audit log");
  assert.ok(health.includes('"available" | "empty" | "unavailable"'), "latest audit states must stay distinct");
  assert.ok(page.includes("Latest audit record"), "latest audit record must be shown");
  assert.ok(page.includes("No audit records yet."), "empty audit log must not read as unavailable");
});
