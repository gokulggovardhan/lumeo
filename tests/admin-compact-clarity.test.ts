import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

// Owner direction 2026-12-28: admin shows necessary information only,
// compact and clear, with no function or data loss. Real Hits is one
// card; unavailable is honest, never a false zero.
test("Real Hits is one compact card with short labels and mini chart", () => {
  const panel = read("components/admin/analytics/LiveTrafficPanel.tsx");
  assert.match(panel, /Real Hits · Live/);
  assert.match(panel, /Live · updated/);
  for (const label of [
    "Hits · 60 sec",
    "Hits · 5 min",
    "Visitors · 5 min",
    "Sessions · 5 min",
  ]) {
    assert.ok(panel.includes(label), `missing short label: ${label}`);
  }
  // Mobile stats are two per row; desktop four.
  assert.match(panel, /grid grid-cols-2 gap-3 lg:grid-cols-4/);
  // Mini chart over the existing minute buckets, labelled for AT.
  assert.match(panel, /Last 10 minutes/);
  assert.match(panel, /role="img"/);
  assert.match(panel, /minuteBuckets\.map/);
  // Recent hits: page, time and combined place only.
  assert.match(panel, /Recent hits/);
  assert.match(panel, /locationLabel\(hit\)/);
  assert.match(panel, /Unknown Location/);
  assert.match(panel, /No IP or visitor ID shown/);
  // Known/unknown place counts are kept, combined into one line.
  assert.match(panel, /knownLocationPageViewsLastFiveMinutes/);
  assert.match(panel, /unknownLocationPageViewsLastFiveMinutes/);
  // Premium zero state names the last hit; unavailable is not zero.
  assert.match(panel, /No hits in the last 30 minutes/);
  assert.match(panel, /Last hit \{formatTime\(data\.summary\.lastPageViewAt\)\}/);
  assert.match(panel, /Unavailable/);
  assert.match(panel, /This is not a zero/);
  // No nested metric/section cards inside the one card.
  assert.doesNotMatch(panel, /AdminMetricCard|AdminSectionCard/);
  // Poll diet and privacy scope unchanged.
  assert.match(panel, /REFRESH_INTERVAL_MS = 60_000/);
  assert.match(panel, /document\.visibilityState === "visible"/);
  assert.doesNotMatch(panel, /raw_ip|latitude|longitude|street_address/i);
});

test("admin pages keep short necessary wording, no duplicate blocks", () => {
  const overview = read("app/admin/(protected)/page.tsx");
  // Build revision lives on Health; counts live in attention items.
  assert.doesNotMatch(overview, /Current revision/);
  assert.doesNotMatch(overview, /Critical errors open:/);
  assert.match(overview, /Requires attention/);
  assert.match(overview, /grid grid-cols-2 gap-3 xl:grid-cols-4/);

  const analytics = read("app/admin/(protected)/analytics/page.tsx");
  assert.match(analytics, /title="Analytics"/);
  assert.match(analytics, /<LiveTrafficPanel/);
  // Truncation honesty and collapsed detail are preserved.
  assert.match(analytics, /Outside top 15 is not zero/);
  assert.equal((analytics.match(/<CollapsedSection\s+title=/g) ?? []).length, 6);

  const privacy = read(
    "components/admin/analytics/AnalyticsPrivacyNotice.tsx",
  );
  // Same privacy facts, folded behind one short summary line.
  assert.match(privacy, /<details/);
  assert.match(privacy, /No IP, documents or emails stored/);
  assert.match(privacy, /does not store raw IP addresses/);

  for (const [path, phrase] of [
    ["app/admin/(protected)/tools/page.tsx", "Every save is audited"],
    ["app/admin/(protected)/seo/page.tsx", "on code defaults"],
    ["app/admin/(protected)/errors/page.tsx", "Verified resolved"],
    ["app/admin/(protected)/settings/page.tsx", "Backup & Restore"],
    ["app/admin/(protected)/health/page.tsx", "Free-tier headroom"],
    ["app/admin/(protected)/inbox/page.tsx", "InboxClient"],
  ] as const) {
    assert.ok(read(path).includes(phrase), `${path} lost: ${phrase}`);
  }
});
