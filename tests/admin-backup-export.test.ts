import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BACKUP_TABLES,
  buildAdminBackup,
  selectRetainedBackups,
  verifyAdminBackup,
  type BackupData,
} from "../lib/admin/backup.ts";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const sample: BackupData = {
  tool_categories: [{ id: 1, slug: "merge" }],
  pdf_tools: [{ id: 2, slug: "merge-pdf", enabled: true }],
  announcements: [],
  seo_settings: [{ route: "/", title: "Lumeo" }],
  site_settings: [{ key: "maintenance_mode", value: { enabled: false } }],
};

test("backup scope is admin-managed tables only, never documents/secrets/PII", () => {
  assert.deepEqual([...BACKUP_TABLES], [
    "tool_categories", "pdf_tools", "announcements", "seo_settings", "site_settings",
  ]);
  for (const banned of ["feedback_queries", "audit_logs", "analytics_events", "admin_members", "error_logs"]) {
    assert.ok(!(BACKUP_TABLES as readonly string[]).includes(banned), banned);
  }
});

test("backup checksum verifies and tampering or extra tables fail", async () => {
  const backup = await buildAdminBackup(sample, "2026-12-24T00:00:00.000Z");
  assert.equal(backup.counts.pdf_tools, 1);
  assert.match(backup.checksumSha256, /^[0-9a-f]{64}$/);
  assert.equal(await verifyAdminBackup(backup), true);
  const tampered = structuredClone(backup);
  (tampered.data.pdf_tools[0] as { enabled: boolean }).enabled = false;
  assert.equal(await verifyAdminBackup(tampered), false);
  const extra = structuredClone(backup) as unknown as { data: Record<string, unknown> };
  extra.data.feedback_queries = [{ email: "x@example.com" }];
  assert.equal(await verifyAdminBackup(extra), false);
});

test("retention keeps 7 daily + 12 monthly, manual never auto-deleted", () => {
  const items = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, createdAt: `2026-12-${String(24 - i).padStart(2, "0")}T00:00:00Z`, kind: "daily" as const })),
    ...Array.from({ length: 14 }, (_, i) => ({ id: `m${i}`, createdAt: `2026-${String(12 - (i % 12)).padStart(2, "0")}-01T00:00:00Z`, kind: "monthly" as const })),
    { id: "keep1", createdAt: "2025-01-01T00:00:00Z", kind: "manual" as const },
  ];
  const keep = selectRetainedBackups(items);
  assert.equal([...keep].filter((id) => id.startsWith("d")).length, 7);
  assert.equal([...keep].filter((id) => id.startsWith("m")).length, 12);
  assert.ok(keep.has("keep1"));
});

test("download route is owner-only, fail-closed, audit-gated, no-store", () => {
  const route = read("app/admin/(protected)/settings/backup/route.ts");
  assert.ok(route.includes("canManageSettings(admin.role)"), "owner gate missing");
  assert.ok(route.includes("status: 403"), "403 missing");
  assert.ok(route.includes("No partial backup was created"), "fail-closed wording missing");
  assert.ok(route.includes("audit log could not be recorded"), "audit gate missing");
  assert.ok(route.includes('"Cache-Control": "no-store"'), "no-store missing");
  assert.ok(route.includes("attachment; filename="), "download disposition missing");
  assert.ok(route.includes(".range(from, from + 999)"), "paginated read missing (silent truncation risk)");
  assert.ok(!/feedback_queries|admin_members|service_role/i.test(route), "banned source in route");
});

test("settings shows real Backup now and honest remaining stored/restore state", () => {
  const page = read("app/admin/(protected)/settings/page.tsx");
  assert.ok(page.includes("/admin/settings/backup"), "backup download link missing");
  assert.ok(page.includes("Backup now"), "Backup now missing");
  assert.ok(page.includes("Stored backup list"), "stored/restore honesty missing");
  assert.ok(page.includes("never included"), "scope honesty missing");
});
