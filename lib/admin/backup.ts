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

// Restore-preview (verify-only): parse and verify an uploaded Backup now
// file and summarize it. This never writes anywhere — stored backups and
// restore stay disabled until the storage step with its owner gate.
export const BACKUP_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;

export type BackupPreview =
  | {
      ok: true;
      createdAt: string;
      counts: Record<BackupTable, number>;
      totalRows: number;
      checksumSha256: string;
      checksumPrefix: string;
    }
  | { ok: false; reason: string };

export async function summarizeBackupPreview(
  input: unknown,
  byteLength?: number,
): Promise<BackupPreview> {
  if (byteLength !== undefined && byteLength > BACKUP_PREVIEW_MAX_BYTES) {
    return { ok: false, reason: "oversize" };
  }
  let payload: unknown = input;
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).length > BACKUP_PREVIEW_MAX_BYTES) {
      return { ok: false, reason: "oversize" };
    }
    try {
      payload = JSON.parse(input);
    } catch {
      return { ok: false, reason: "invalid-json" };
    }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "invalid-format" };
  }
  const p = payload as Record<string, unknown>;
  if (p.format !== BACKUP_FORMAT) return { ok: false, reason: "invalid-format" };
  if (p.version !== BACKUP_VERSION) return { ok: false, reason: "unsupported-version" };
  if (
    typeof p.createdAt !== "string" ||
    Number.isNaN(Date.parse(p.createdAt))
  ) {
    return { ok: false, reason: "invalid-created-at" };
  }
  if (
    !Array.isArray(p.tables) ||
    p.tables.join(",") !== [...BACKUP_TABLES].join(",")
  ) {
    return { ok: false, reason: "invalid-tables" };
  }
  if (!p.data || typeof p.data !== "object" || Array.isArray(p.data)) {
    return { ok: false, reason: "invalid-tables" };
  }
  const data = p.data as Record<string, unknown>;
  // Exact scope: exactly the 5 admin-managed tables, no extra table.
  if (Object.keys(data).sort().join(",") !== [...BACKUP_TABLES].sort().join(",")) {
    return { ok: false, reason: "invalid-tables" };
  }
  for (const table of BACKUP_TABLES) {
    if (!Array.isArray(data[table])) return { ok: false, reason: "invalid-tables" };
  }
  if (!p.counts || typeof p.counts !== "object" || Array.isArray(p.counts)) {
    return { ok: false, reason: "counts-mismatch" };
  }
  const counts = p.counts as Record<string, unknown>;
  if (Object.keys(counts).sort().join(",") !== [...BACKUP_TABLES].sort().join(",")) {
    return { ok: false, reason: "counts-mismatch" };
  }
  for (const table of BACKUP_TABLES) {
    if (counts[table] !== (data[table] as unknown[]).length) {
      return { ok: false, reason: "counts-mismatch" };
    }
  }
  if (
    typeof p.checksumSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(p.checksumSha256)
  ) {
    return { ok: false, reason: "checksum-mismatch" };
  }
  // Final gate: full format/version/exact-tables/counts/SHA-256 verify.
  if (!(await verifyAdminBackup(payload))) {
    return { ok: false, reason: "checksum-mismatch" };
  }
  const previewCounts = Object.fromEntries(
    BACKUP_TABLES.map((t) => [t, (data[t] as unknown[]).length]),
  ) as Record<BackupTable, number>;
  return {
    ok: true,
    createdAt: p.createdAt,
    counts: previewCounts,
    totalRows: Object.values(previewCounts).reduce((a, b) => a + b, 0),
    checksumSha256: p.checksumSha256,
    checksumPrefix: p.checksumSha256.slice(0, 12),
  };
}

// Stored backups in existing Supabase (owner-approved 2026-12-26, ₹0).
// Same admin-managed scope; actual restore stays disabled until synthetic
// restore proof passes against the live storage table.
export type StoredBackupKind = "daily" | "monthly" | "manual";
export type StoredBackupSummary = {
  id: string;
  kind: StoredBackupKind;
  createdAt: string;
  totalRows: number;
  checksumPrefix: string;
};

export function summarizeStoredBackup(row: {
  id: string;
  kind: string;
  created_at: string;
  total_rows: number;
  checksum_sha256: string;
}): StoredBackupSummary | null {
  if (!["daily", "monthly", "manual"].includes(row.kind)) return null;
  if (!/^[0-9a-f]{64}$/.test(row.checksum_sha256)) return null;
  return {
    id: row.id,
    kind: row.kind as StoredBackupKind,
    createdAt: row.created_at,
    totalRows: row.total_rows,
    checksumPrefix: row.checksum_sha256.slice(0, 12),
  };
}

// Restore gate design (not yet enabled): a verified preview plus the exact
// typed word RESTORE plus a safety snapshot first. Pure validator so the
// gate is regression-tested before any restore write exists.
export function validateRestoreConfirmation(input: {
  typed: string;
  previewOk: boolean;
  safetySnapshotOk: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.previewOk) return { ok: false, reason: "preview-not-verified" };
  if (input.typed !== "RESTORE") return { ok: false, reason: "type-restore-required" };
  if (!input.safetySnapshotOk) return { ok: false, reason: "safety-snapshot-required" };
  return { ok: true };
}
