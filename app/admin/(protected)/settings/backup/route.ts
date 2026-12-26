import { getAdminContext } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { buildAdminBackup, summarizeBackupPreview } from "@/lib/admin/backup";
import { getStoredBackupPayload, readAdminBackupData } from "@/lib/admin/backup-store";
import { canManageSettings } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner-only Backup now download. Fail-closed: any table read error or
// audit failure means no file is produced (never a partial backup).
export async function GET(request: Request) {
  const admin = await getAdminContext();
  if (!admin.authenticated || !admin.authorized || !canManageSettings(admin.role)) {
    return new Response("Owner access required.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const storedId = new URL(request.url).searchParams.get("stored");
  if (storedId) {
    const stored = await getStoredBackupPayload(storedId);
    if (!stored) {
      return new Response("Stored backup unavailable. No file was produced.", {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }
    // Re-verify exact tables/counts before download; scheduled backups are
    // rebuilt with a fresh canonical checksum so the downloaded file always
    // passes restore-preview verification.
    const payload = stored.payload as { data?: never; createdAt?: string };
    let rebuilt = null;
    try {
      rebuilt = payload?.data
        ? await buildAdminBackup(payload.data, payload.createdAt ?? stored.created_at)
        : null;
    } catch {
      rebuilt = null;
    }
    const preview = rebuilt ? await summarizeBackupPreview(rebuilt) : { ok: false as const };
    // Stored counts/total must match the payload exactly; manual backups
    // must also match their creation checksum (scheduled checksums are
    // SQL-side, so their counts/total are the cross-check here).
    const storedCounts = stored.counts as Record<string, number> | null;
    const countsMatch =
      rebuilt !== null &&
      storedCounts !== null &&
      Object.entries(rebuilt.counts).every(([t, n]) => storedCounts[t] === n) &&
      Object.values(rebuilt.counts).reduce((a, b) => a + b, 0) === stored.total_rows &&
      (stored.kind !== "manual" || rebuilt.checksumSha256 === stored.checksum_sha256);
    if (!rebuilt || !preview.ok || !countsMatch) {
      return new Response("Stored backup failed verification. No file was produced.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const auditStored = await writeAuditLog({
      action: "backup_stored_download",
      entityType: "admin_backup",
      entityId: stored.id,
      summary: `Owner downloaded stored admin backup (${stored.kind}, ${stored.total_rows} rows).`,
    });
    if (!auditStored.ok) {
      return new Response("Backup blocked: the audit log could not be recorded, so no file was produced.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return new Response(JSON.stringify(rebuilt, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="lumeo-admin-backup-${stored.created_at.slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const supabase = await createClient();
  const data = await readAdminBackupData(supabase);
  if (!data) {
    return new Response("Backup unavailable: a data source could not be read. No partial backup was created.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const createdAt = new Date().toISOString();
  const backup = await buildAdminBackup(data, createdAt);
  const audit = await writeAuditLog({
    action: "backup_download",
    entityType: "admin_backup",
    entityId: createdAt,
    summary: `Owner downloaded admin backup (${Object.values(backup.counts).reduce((a, b) => a + b, 0)} rows, checksum ${backup.checksumSha256.slice(0, 12)}).`,
  });
  if (!audit.ok) {
    return new Response("Backup blocked: the audit log could not be recorded, so no file was produced.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const filename = `lumeo-admin-backup-${createdAt.slice(0, 10)}.json`;
  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
