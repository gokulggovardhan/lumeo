import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BACKUP_PREVIEW_MAX_BYTES,
  BACKUP_TABLES,
  buildAdminBackup,
  selectRetainedBackups,
  summarizeBackupPreview,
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
  assert.ok(route.includes("readAdminBackupData"), "shared paginated reader missing");
  const store = read("lib/admin/backup-store.ts");
  assert.ok(store.includes(".range(from, from + 999)"), "paginated read missing (silent truncation risk)");
  assert.ok(!/feedback_queries|admin_members|service_role/i.test(route), "banned source in route");
});

test("settings shows real Backup now and honest remaining stored/restore state", () => {
  const page = read("app/admin/(protected)/settings/page.tsx");
  assert.ok(page.includes("/admin/settings/backup"), "backup download link missing");
  assert.ok(page.includes("Backup now"), "Backup now missing");
  assert.ok(page.includes("Stored backups"), "stored/restore honesty missing");
  assert.ok(page.includes("Never documents"), "scope honesty missing");
});

test("restore-preview summarizes a valid synthetic backup, verify-only", async () => {
  const backup = await buildAdminBackup(sample, "2026-12-25T00:00:00.000Z");
  const preview = await summarizeBackupPreview(JSON.stringify(backup));
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.equal(preview.createdAt, "2026-12-25T00:00:00.000Z");
  assert.deepEqual(preview.counts, {
    tool_categories: 1,
    pdf_tools: 1,
    announcements: 0,
    seo_settings: 1,
    site_settings: 1,
  });
  assert.equal(preview.totalRows, 4);
  assert.equal(preview.checksumSha256, backup.checksumSha256);
  assert.equal(preview.checksumPrefix, backup.checksumSha256.slice(0, 12));
});

test("restore-preview rejects tamper, extra table, wrong format/version, counts, oversize, non-JSON", async () => {
  const backup = await buildAdminBackup(sample, "2026-12-25T00:00:00.000Z");

  const tampered = structuredClone(backup);
  (tampered.data.pdf_tools[0] as { enabled: boolean }).enabled = false;
  assert.deepEqual(await summarizeBackupPreview(tampered), {
    ok: false,
    reason: "checksum-mismatch",
  });

  const extra = structuredClone(backup) as unknown as {
    data: Record<string, unknown>;
  };
  extra.data.feedback_queries = [{ email: "x@example.com" }];
  assert.deepEqual(await summarizeBackupPreview(extra), {
    ok: false,
    reason: "invalid-tables",
  });

  const wrongFormat = { ...backup, format: "something-else" };
  assert.deepEqual(await summarizeBackupPreview(wrongFormat), {
    ok: false,
    reason: "invalid-format",
  });

  const wrongVersion = { ...backup, version: 2 };
  assert.deepEqual(await summarizeBackupPreview(wrongVersion), {
    ok: false,
    reason: "unsupported-version",
  });

  const wrongCounts = structuredClone(backup);
  wrongCounts.counts.pdf_tools = 99;
  assert.deepEqual(await summarizeBackupPreview(wrongCounts), {
    ok: false,
    reason: "counts-mismatch",
  });

  assert.equal(BACKUP_PREVIEW_MAX_BYTES, 5 * 1024 * 1024);
  assert.deepEqual(
    await summarizeBackupPreview(backup, BACKUP_PREVIEW_MAX_BYTES + 1),
    { ok: false, reason: "oversize" },
  );
  assert.deepEqual(await summarizeBackupPreview("not json {"), {
    ok: false,
    reason: "invalid-json",
  });
  assert.deepEqual(await summarizeBackupPreview(null), {
    ok: false,
    reason: "invalid-format",
  });
});

test("preview action is owner-only, 5 MB capped, audited, and writes nothing", () => {
  const actions = read("app/admin/(protected)/settings/actions.ts");
  const start = actions.indexOf("export async function previewBackupFile");
  assert.ok(start >= 0, "previewBackupFile missing");
  const nextExport = actions.indexOf("\nexport async function", start + 1);
  const previewAction = actions.slice(start, nextExport === -1 ? undefined : nextExport);
  assert.ok(previewAction.includes("requireAdmin()"), "admin gate missing");
  assert.ok(
    previewAction.includes("canManageSettings(admin.role)"),
    "owner gate missing",
  );
  assert.ok(
    previewAction.includes("BACKUP_PREVIEW_MAX_BYTES"),
    "5 MB cap missing",
  );
  assert.ok(
    previewAction.includes("summarizeBackupPreview"),
    "verify-only summarizer missing",
  );
  assert.ok(
    previewAction.includes('action: "backup_preview"'),
    "backup_preview audit missing",
  );
  assert.ok(
    previewAction.includes("nothing was restored or changed"),
    "nothing-changed wording missing",
  );
  // Verify-only contract: the preview action must not touch any table,
  // RPC, storage or cache — audit log is its only write.
  for (const banned of [
    "createClient",
    ".from(",
    ".insert(",
    ".upsert(",
    ".update(",
    ".delete(",
    ".rpc(",
    "revalidatePath",
  ]) {
    assert.ok(!previewAction.includes(banned), `preview must not use ${banned}`);
  }
});

test("settings preview upload is owner-only with nothing-changed wording", () => {
  const page = read("app/admin/(protected)/settings/page.tsx");
  assert.ok(page.includes("previewBackupFile"), "preview action not wired");
  assert.ok(page.includes('name="backup_file"'), "file input missing");
  assert.ok(
    page.includes('accept=".json,application/json"'),
    "JSON accept missing",
  );
  assert.ok(page.includes("Preview backup file"), "preview label missing");
  assert.ok(
    page.includes("nothing is restored or changed"),
    "preview-only wording missing",
  );
  assert.ok(
    page.includes("Actual restore is not"),
    "stored/restore honesty missing",
  );
  const formStart = page.indexOf('aria-label="Preview backup file"');
  assert.ok(formStart >= 0, "preview form missing");
  assert.ok(
    page.slice(Math.max(0, formStart - 200), formStart).includes("canEdit ?"),
    "preview form must be owner-gated (canEdit)",
  );
});
