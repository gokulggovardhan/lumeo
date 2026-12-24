import { getAdminContext } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { BACKUP_TABLES, buildAdminBackup, type BackupData } from "@/lib/admin/backup";
import { canManageSettings } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner-only Backup now download. Fail-closed: any table read error or
// audit failure means no file is produced (never a partial backup).
export async function GET() {
  const admin = await getAdminContext();
  if (!admin.authenticated || !admin.authorized || !canManageSettings(admin.role)) {
    return new Response("Owner access required.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const supabase = await createClient();
  const data = {} as BackupData;
  for (const table of BACKUP_TABLES) {
    // Paginated read: a single select("*") would silently truncate at the
    // PostgREST row cap and produce a checksummed-but-partial backup.
    const rows: unknown[] = [];
    let readError = false;
    for (let from = 0; ; from += 1000) {
      const { data: page, error } = await supabase
        .from(table)
        .select("*")
        .range(from, from + 999);
      if (error || !page) { readError = true; break; }
      rows.push(...page);
      if (page.length < 1000) break;
    }
    if (readError) {
      return new Response("Backup unavailable: a data source could not be read. No partial backup was created.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    data[table] = rows;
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
