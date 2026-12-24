// Admin Backup & Restore core (segregation: database/storage + auth/security).
// Scope is admin-managed data ONLY. User documents, passwords, secrets,
// feedback PII, analytics and audit payloads are never included.
export const BACKUP_FORMAT = "lumeo-admin-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_TABLES = [
  "tool_categories",
  "pdf_tools",
  "announcements",
  "seo_settings",
  "site_settings",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];
export type BackupData = Record<BackupTable, unknown[]>;

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildAdminBackup(data: BackupData, createdAt: string) {
  const counts = Object.fromEntries(BACKUP_TABLES.map((t) => [t, data[t].length]));
  const checksum = await sha256Hex(canonicalJson(data));
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    scope: "admin-managed data only; never user documents, passwords or secrets",
    tables: [...BACKUP_TABLES],
    counts,
    checksumSha256: checksum,
    data,
  };
}

export async function verifyAdminBackup(payload: unknown): Promise<boolean> {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  if (p.format !== BACKUP_FORMAT || p.version !== BACKUP_VERSION) return false;
  if (typeof p.checksumSha256 !== "string" || !p.data || typeof p.data !== "object") return false;
  const data = p.data as Record<string, unknown>;
  // Exact scope: no extra table may ride along in a restore candidate.
  if (Object.keys(data).sort().join(",") !== [...BACKUP_TABLES].sort().join(",")) return false;
  for (const table of BACKUP_TABLES) if (!Array.isArray(data[table])) return false;
  const counts = p.counts as Record<string, unknown> | undefined;
  if (!counts || typeof counts !== "object") return false;
  for (const table of BACKUP_TABLES) {
    if (counts[table] !== (data[table] as unknown[]).length) return false;
  }
  return (await sha256Hex(canonicalJson(data))) === p.checksumSha256;
}

// Retention design for stored backups (7 daily + 12 monthly). Pure selector:
// given stored backup timestamps (ISO), returns which to keep. Manual
// backups are never auto-deleted by this selector.
export function selectRetainedBackups(
  items: Array<{ id: string; createdAt: string; kind: "daily" | "monthly" | "manual" }>,
): Set<string> {
  const keep = new Set<string>();
  const byNewest = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let daily = 0;
  let monthly = 0;
  for (const item of byNewest) {
    if (item.kind === "manual") keep.add(item.id);
    else if (item.kind === "daily" && daily < 7) { keep.add(item.id); daily += 1; }
    else if (item.kind === "monthly" && monthly < 12) { keep.add(item.id); monthly += 1; }
  }
  return keep;
}
