import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("Admin B2: live poll is slow, visible-only and manually refreshable", () => {
  const panel = read("components/admin/analytics/LiveTrafficPanel.tsx");
  assert.match(panel, /REFRESH_INTERVAL_MS = 60_000/);
  assert.doesNotMatch(panel, /10_000|every 10 seconds/);
  assert.match(panel, /document\.visibilityState === "visible"/);
  assert.match(panel, /Auto-refreshes every 60 seconds while this tab is visible/);
  assert.match(panel, /Refresh now/);
  // Unavailable/stale honesty preserved.
  assert.match(panel, /Showing the last verified snapshot/);
  assert.match(panel, /Unable to refresh analytics\./);
});

test("Admin B2: analytics glance first, detail sections collapsed", () => {
  const page = read("app/admin/(protected)/analytics/page.tsx");
  // Glance stays expanded: live panel + Real Audience metrics.
  assert.match(page, /<LiveTrafficPanel/);
  assert.match(page, /<AdminSectionCard\s+title="Real Audience"/);
  assert.match(page, /Verified analytics are unavailable/);
  // Six detail sections collapsed behind native details/summary.
  assert.equal((page.match(/<CollapsedSection\s+title=/g) ?? []).length, 6);
  for (const title of [
    "Geography",
    "Page performance",
    "Tool usage",
    "Operation analytics",
    "Audience environment",
    "Recent operational activity",
  ]) {
    assert.match(page, new RegExp(`<CollapsedSection\\s+title="${title}"`));
  }
  assert.match(page, /<details/);
  assert.match(page, /<summary/);
  // Truncation is labelled with the real RPC/page caps, never silent.
  assert.match(page, /top 12/);
  assert.match(page, /Top 25 pages/);
  assert.match(page, /Top 15 tools by opens/);
  assert.match(page, /Top 15 tools by successful processing/);
  assert.match(page, /Latest 40/);
});

test("Admin B2: tools outside top 15 are not false zeros", () => {
  const tools = read("app/admin/(protected)/tools/page.tsx");
  assert.doesNotMatch(tools, /opensBySlug\.get\(tool\.slug\) \?\? 0/);
  assert.match(tools, /Outside top 15/);
  assert.match(tools, /topToolsTruncated/);
  // Analytics unavailable still reads Unavailable, never zero.
  assert.match(tools, /Unavailable/);
});

test("Admin B2: public announcement banner is briefly cacheable", () => {
  const route = read("app/api/public/announcements/route.ts");
  assert.match(route, /public, max-age=60, s-maxage=60, stale-while-revalidate=300/);
  // B2 verifier condition (B3): error-empty (null) response is no-store,
  // success stays public-cacheable above.
  assert.match(route, /items === null/);
  assert.match(route, /"Cache-Control": "no-store"/);
  const banner = read("components/AnnouncementBanner.tsx");
  assert.doesNotMatch(banner, /cache: "no-store"/);
  // Fail-open behaviour preserved.
  assert.match(banner, /Fails open/);
});
