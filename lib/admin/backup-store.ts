// Stored admin backups in existing Supabase (segregation: database/storage
// + backend/API + auth/security). Owner-approved 2026-12-26, ₹0.
// Fail-honest: until the admin_backups migration is applied to production,
// reads report unavailable instead of pretending stored backups work.
import {
  BACKUP_TABLES,
  buildAdminBackup,
  summarizeStoredBackup,
  type BackupData,
  type StoredBackupSummary,
} from "@/lib/admin/backup";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Paginated read of exactly the five admin-managed tables. Any source
// error returns null: never a partial backup.
export async function readAdminBackupData(
  supabase: Supabase,
): Promise<BackupData | null> {
  const data = {} as BackupData;
  for (const table of BACKUP_TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error } = await supabase
        .from(table)
        .select("*")
        .range(from, from + 999);
      if (error || !page) return null;
      rows.push(...page);
      if (page.length < 1000) break;
    }
    data[table] = rows;
  }
  return data;
}

export type StoredBackupList =
  | { available: true; items: StoredBackupSummary[] }
  | { available: false; items: [] };

export async function listStoredBackups(): Promise<StoredBackupList> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("admin_backups")
    .select("id, kind, created_at, total_rows, checksum_sha256")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !data) return { available: false, items: [] };
  const items = data
    .map((row) => summarizeStoredBackup(row))
    .filter((item): item is StoredBackupSummary => item !== null);
  return { available: true, items };
}

export async function storeManualBackup(
  userId: string,
): Promise<
  | { ok: true; id: string; totalRows: number; checksumPrefix: string }
  | { ok: false; reason: string }
> {
  const supabase = await createClient();
  const data = await readAdminBackupData(supabase);
  if (!data) return { ok: false, reason: "source-unavailable" };
  const createdAt = new Date().toISOString();
  const backup = await buildAdminBackup(data, createdAt);
  const totalRows = Object.values(backup.counts).reduce((a, b) => a + b, 0);
  const { data: inserted, error } = await supabase
    .from("admin_backups")
    .insert({
      kind: "manual",
      backup_date: createdAt.slice(0, 10),
      payload: backup,
      checksum_sha256: backup.checksumSha256,
      counts: backup.counts,
      total_rows: totalRows,
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !inserted) return { ok: false, reason: "storage-unavailable" };
  return {
    ok: true,
    id: inserted.id,
    totalRows,
    checksumPrefix: backup.checksumSha256.slice(0, 12),
  };
}

export async function getStoredBackupPayload(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("admin_backups")
    .select("id, kind, created_at, payload, checksum_sha256, counts, total_rows")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function deleteStoredBackup(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("admin_backups")
    .delete({ count: "exact" })
    .eq("id", id);
  return !error && count === 1;
}
