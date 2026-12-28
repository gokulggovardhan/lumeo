import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

// Admin B1 (approved roadmap): Overview = attention/all-clear + 4 numbers
// (today visitors, tool opens, success %, downloads) + unread/critical
// counts. Sections duplicating Analytics/Tools/Inbox/Errors/Audit/Health
// and the nav are removed; their data stays on those pages (no data loss).
test("Admin B1 dashboard is attention plus exactly four numbers", () => {
  const dashboard = read("app/admin/(protected)/page.tsx");

  assert.match(dashboard, /Requires attention/);
  assert.match(dashboard, /Nothing needs immediate attention/);
  for (const label of ["Visitors", "Tool Opens", "Processing Success", "Downloads"]) {
    assert.ok(dashboard.includes(`label="${label}"`), `missing metric: ${label}`);
  }
  assert.equal((dashboard.match(/<AdminMetricCard/g) ?? []).length, 4);
  assert.match(dashboard, /uniqueVisitors/);
  assert.match(dashboard, /unread Inbox message/);
  assert.match(dashboard, /critical error/);

  for (const removed of [
    "Platform status",
    "Processing health",
    "Tool activity",
    "Inbox summary",
    "Recent errors",
    "Recent Admin activity",
    "Quick actions",
    "AnalyticsTrendChart",
    "getFeedbackQueries",
    "getUnresolvedErrorLogs",
    "getAuditLogs",
    "sevenDayTotals",
    "topToolsByOpens",
  ]) {
    assert.ok(!dashboard.includes(removed), `duplicated block still present: ${removed}`);
  }
  // Two verified-traffic reads: today (cards) + 7-day daily (chart/delta).
  // Owner-requested chart 2026-12-23; no polling, no duplicated sections.
  assert.equal((dashboard.match(/getVerifiedTraffic\(/g) ?? []).length, 2);
  assert.match(dashboard, /OverviewTrendChart/);
  assert.match(dashboard, /7-day trend is unavailable/);
});

test("Admin B1 dashboard keeps honest unavailable states, never false zeros", () => {
  const dashboard = read("app/admin/(protected)/page.tsx");

  assert.match(dashboard, /No zeros are shown for failed data/);
  assert.match(dashboard, /unreadInbox\.error/);
  assert.match(dashboard, /Inbox count is unavailable/);
  assert.match(dashboard, /errorSummary\.error/);
  assert.match(dashboard, /successRate === null \? "N\/A"/);
  // Attention links to the owning pages are preserved.
  for (const href of ["/admin/inbox?read=unread", "/admin/errors", "/admin/tools", "/admin/health", "/admin/analytics", "/admin/settings"]) {
    assert.ok(dashboard.includes(href), `missing attention link: ${href}`);
  }
  // Private/dynamic Admin targets are never RSC-prefetched.
  assert.match(dashboard, /href=\{item\.href\}\s+prefetch=\{false\}/);
  assert.match(dashboard, /href="\/admin\/analytics" prefetch=\{false\}/);
  assert.doesNotMatch(dashboard, /fake|placeholder|AI insight/i);
});
