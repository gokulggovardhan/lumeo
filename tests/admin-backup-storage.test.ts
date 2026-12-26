import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildAdminBackup,
  summarizeBackupPreview,
  summarizeStoredBackup,
  validateRestoreConfirmation,
  type BackupData,
} from "../lib/admin/backup.ts";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const migration = read(
  "supabase/migrations/20261226220000_admin_backups_storage.sql",
);

test("migration stores only admin-managed scope, owner-only RLS, no anon", () => {
  for (const table of [
    "tool_categories",
    "pdf_tools",
    "announcements",
    "seo_settings",
    "site_settings",
  ]) {
    assert.ok(migration.includes(table), table);
  }
  for (const banned of [
    "feedback_queries",
    "audit_logs",
    "analytics_events",
    "admin_members",
    "error_logs",
  ]) {
    assert.ok(!migration.includes(`from public.${banned}`), banned);
  }
  assert.ok(migration.includes("enable row level security"));
  assert.ok(migration.includes("revoke all on table public.admin_backups from anon"));
  assert.ok(migration.includes("public.is_owner()"));
  assert.ok(migration.includes("kind = 'manual'"), "insert policy manual-only");
});

test("daily automatic backup + retention 7 daily / 12 monthly / manual kept", () => {
  assert.ok(migration.includes("create_scheduled_admin_backup"));
  assert.ok(migration.includes("pg_cron"));
  assert.ok(migration.includes("'30 20 * * *'"), "02:00 IST schedule");
  assert.ok(migration.includes("limit 7"));
  assert.ok(migration.includes("limit 12"));
  assert.ok(!/delete from public\.admin_backups b\s+where b\.kind = 'manual'/.test(migration));
  assert.ok(migration.includes("on conflict (backup_date)"), "one scheduled per day");
  assert.ok(migration.includes("'backup_scheduled'"), "scheduled store audit missing");
  const route = read("app/admin/(protected)/settings/backup/route.ts");
  assert.ok(route.includes("countsMatch"), "stored counts cross-check missing");
  assert.ok(route.includes('stored.kind !== "manual"'), "manual checksum cross-check missing");
});

test("stored summary rejects bad kind/checksum; restore gate needs preview+RESTORE+snapshot", () => {
  const ok = summarizeStoredBackup({
    id: "x",
    kind: "daily",
    created_at: "2026-12-26T20:30:00Z",
    total_rows: 4,
    checksum_sha256: "a".repeat(64),
  });
  assert.equal(ok?.checksumPrefix, "a".repeat(12));
  assert.equal(
    summarizeStoredBackup({
      id: "x",
      kind: "hourly",
      created_at: "2026-12-26T20:30:00Z",
      total_rows: 4,
      checksum_sha256: "a".repeat(64),
    }),
    null,
  );
  assert.deepEqual(
    validateRestoreConfirmation({ typed: "RESTORE", previewOk: true, safetySnapshotOk: true }),
    { ok: true },
  );
  assert.equal(
    validateRestoreConfirmation({ typed: "restore", previewOk: true, safetySnapshotOk: true }).ok,
    false,
  );
  assert.equal(
    validateRestoreConfirmation({ typed: "RESTORE", previewOk: false, safetySnapshotOk: true }).ok,
    false,
  );
  assert.equal(
    validateRestoreConfirmation({ typed: "RESTORE", previewOk: true, safetySnapshotOk: false }).ok,
    false,
  );
});

test("synthetic stored round-trip: build -> stored shape -> preview verifies", async () => {
  const data: BackupData = {
    tool_categories: [{ id: 1 }],
    pdf_tools: [{ id: 2, slug: "merge-pdf" }],
    announcements: [],
    seo_settings: [],
    site_settings: [{ key: "maintenance_mode", value: { enabled: false } }],
  };
  const backup = await buildAdminBackup(data, "2026-12-26T20:30:00.000Z");
  const storedRow = {
    kind: "manual",
    payload: backup,
    checksum_sha256: backup.checksumSha256,
    counts: backup.counts,
    total_rows: 3,
  };
  const preview = await summarizeBackupPreview(storedRow.payload);
  assert.equal(preview.ok, true);
  if (preview.ok) assert.equal(preview.totalRows, 3);
});

test("settings UI is honest: activation pending state, restore not enabled, no fake restore button", () => {
  const page = read("app/admin/(protected)/settings/page.tsx");
  assert.ok(page.includes("Stored backups"));
  assert.ok(page.includes("Store backup now"));
  assert.ok(page.includes("not activated yet"));
  assert.ok(page.includes("Actual restore is not"));
  assert.ok(page.includes("type-RESTORE"));
  assert.ok(!page.includes("Restore now"), "no fake restore button");
  const actions = read("app/admin/(protected)/settings/actions.ts");
  assert.ok(actions.includes("storeBackupNow"));
  assert.ok(actions.includes("deleteStoredBackupAction"));
  assert.ok(actions.includes('action: "backup_stored"'));
  assert.ok(actions.includes('action: "backup_stored_delete"'));
});
