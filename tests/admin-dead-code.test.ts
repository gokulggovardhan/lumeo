import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

// Admin B3 dead-code guard: the legacy analytics/overview readers and the
// two orphaned components were removed after B1/B2 stopped using them.
// This test is RED on any tree where they return and GREEN after B3.
const REMOVED_SYMBOLS = [
  "getOverviewData",
  "getAnalyticsSummary",
  "getRecentAnalyticsEvents",
  "collapseUnknownLocationRuns",
  "OverviewData",
  "AnalyticsSummary",
  "RecentAnalyticsEvent",
  "RecentActivityRow",
  "getErrorLogs",
  "getUnresolvedErrorLogs",
  "AnalyticsDistribution",
  "RecentActivityTable",
  "RECENT_ACTIVITY_PREVIEW_SIZE",
  "RECENT_ACTIVITY_PAGE_SIZE",
] as const;

test("Admin B3: dead components are deleted, live neighbours remain", () => {
  assert.equal(existsSync("components/admin/analytics/AnalyticsDistribution.tsx"), false);
  assert.equal(existsSync("components/admin/analytics/RecentActivityTable.tsx"), false);
  for (const live of [
    "components/admin/analytics/AnalyticsBarList.tsx",
    "components/admin/analytics/AnalyticsTrendChart.tsx",
    "components/admin/analytics/LiveTrafficPanel.tsx",
  ]) {
    assert.equal(existsSync(live), true, `${live} must remain`);
  }
});

test("Admin B3: legacy readers removed from lib/admin, live readers remain", () => {
  const data = read("lib/admin/data.ts");
  for (const symbol of REMOVED_SYMBOLS.slice(0, 8)) {
    assert.doesNotMatch(data, new RegExp(`\\b${symbol}\\b`), `${symbol} must be gone from data.ts`);
  }
  // Legacy RPC names leave with the readers (DB objects themselves are B3b).
  for (const rpc of [
    "get_admin_analytics_summary",
    "get_admin_conversion_diagnostics",
    "get_admin_recent_analytics_events",
  ]) {
    assert.doesNotMatch(data, new RegExp(`\\b${rpc}\\b`), `${rpc} must be gone from data.ts`);
  }
  for (const live of [
    "getPdfTools",
    "getFeedbackQueries",
    "getAuditLogs",
    "getUnreadInboxCount",
    "getAdminMembers",
    "resolveAdminEmails",
    "isRecord",
    "stringValue",
  ]) {
    assert.match(data, new RegExp(`\\b${live}\\b`), `${live} must remain in data.ts`);
  }

  const errors = read("lib/admin/errors.ts");
  assert.doesNotMatch(errors, /\bgetErrorLogs\b/);
  assert.doesNotMatch(errors, /\bgetUnresolvedErrorLogs\b/);
  assert.match(errors, /\bgetErrorLogPage\b/);
  assert.match(errors, /\bgetErrorLogSummary\b/);
});

test("Admin B3: removed symbols do not return anywhere in app code", () => {
  // Files that legitimately name a removed symbol in a does-not-match pin.
  const pinFiles = new Set([
    "tests/admin-dead-code.test.ts",
    "tests/admin-dashboard-slim.test.ts",
    "tests/admin-operational-correctness.test.ts",
    "tests/admin-v2-analytics-tools.test.ts",
    "tests/admin-v2-foundation.test.ts",
    "scripts/verify-control-center.mjs",
  ]);
  const pattern = new RegExp(`\\b(${REMOVED_SYMBOLS.join("|")})\\b`);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else if (/\.(ts|tsx|mts|mjs|js|jsx)$/.test(entry) && !pinFiles.has(path)) {
        if (pattern.test(read(path))) offenders.push(path);
      }
    }
  };
  for (const root of ["app", "components", "lib", "tests", "scripts", "e2e"]) {
    if (existsSync(root)) walk(root);
  }
  assert.deepEqual(offenders, []);
});

test("Admin B3: homepage_tool_slots path stays live", () => {
  const catalog = read("lib/public-catalog/data.ts");
  assert.match(catalog, /get_public_homepage_tools/);
  assert.match(catalog, /public-homepage-tools/);
});

test("Admin B2 condition: announcement error-empty response is not public-cached", () => {
  const route = read("app/api/public/announcements/route.ts");
  // Success caching unchanged.
  assert.match(route, /public, max-age=60, s-maxage=60, stale-while-revalidate=300/);
  // Null (upstream error) returns empty with no-store, before the cached path.
  const nullBranch = route.indexOf("items === null");
  assert.ok(nullBranch >= 0, "route must branch on null items");
  const noStore = route.indexOf('"Cache-Control": "no-store"', nullBranch);
  const publicCache = route.indexOf("public, max-age=60", nullBranch);
  assert.ok(noStore > nullBranch, "null branch must set no-store");
  assert.ok(publicCache > noStore, "public cache must only follow the null branch");
});
