// Synthetic restore proof (segregation: database/storage + auth/security).
// PURE and UNWIRED: no Supabase client, no route, no server action and no UI
// imports this module. It proves restore semantics against an injected
// store (in-memory fake in tests) before any production restore write is
// designed or enabled. Scope stays admin-managed data only, exactly the
// five BACKUP_TABLES; user documents, passwords, secrets and feedback PII
// can never ride along because preview verification rejects extra tables.
import {
  BACKUP_TABLES,
  buildAdminBackup,
  canonicalJson,
  summarizeBackupPreview,
  BACKUP_PREVIEW_MAX_BYTES,
  validateRestoreConfirmation,
  type BackupData,
  type BackupTable,
} from "./backup.ts";

// Insert parents before children (tool_categories before pdf_tools, whose
// rows may carry category_id). Delete in exact reverse so children go
// first. BACKUP_TABLES is already declared in dependency order.
export const RESTORE_INSERT_ORDER: readonly BackupTable[] = BACKUP_TABLES;
export const RESTORE_DELETE_ORDER: readonly BackupTable[] = [
  ...BACKUP_TABLES,
].reverse() as BackupTable[];

export type RestoreStep = {
  action: "delete" | "insert";
  table: BackupTable;
  // Insert row count from the backup; delete count is whatever is live,
  // so it is null in a plan built from the backup alone.
  rows: number | null;
};

export type RestorePlan = {
  checksumSha256: string;
  counts: Record<BackupTable, number>;
  totalRows: number;
  steps: RestoreStep[];
  data: BackupData;
};

// Injected store contract. A future production implementation MUST make
// replaceAll a single database transaction (one RPC); the rollback in
// applyRestoreSynthetic is a second line of defence, not a substitute for
// atomicity. Tests inject a deliberately non-atomic fake to prove it.
export type RestoreStore = {
  readAll: () => Promise<BackupData>;
  replaceAll: (data: BackupData, plan: RestorePlan) => Promise<void>;
};

export type RestorePlanResult =
  | { ok: true; plan: RestorePlan }
  | { ok: false; reason: string };

export type RestoreApplyResult =
  | {
      ok: true;
      status: "restored" | "already-restored";
      totalRows: number;
      safetyChecksumSha256: string | null;
    }
  | { ok: false; reason: string; safetyChecksumSha256: string | null };

function rowIdentities(row: unknown): string[] {
  if (!row || typeof row !== "object" || Array.isArray(row)) return [];
  const record = row as Record<string, unknown>;
  const identities: string[] = [];
  for (const field of ["id", "slug", "route", "key"]) {
    const value = record[field];
    if (typeof value === "string" && value.length > 0) {
      identities.push(`${field}:${value}`);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      identities.push(`${field}:${value}`);
    }
  }
  return identities;
}

// Row-level fail-closed checks preview verification cannot do: every row
// is a plain object with a unique identity, and any pdf_tools.category_id
// must resolve inside the same backup (no partial/dangling restore).
function validateRestoreRows(data: BackupData): string | null {
  for (const table of BACKUP_TABLES) {
    const seen = new Set<string>();
    for (const row of data[table]) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        return `invalid-row:${table}`;
      }
      const identities = rowIdentities(row);
      if (identities.length === 0) return `missing-row-identity:${table}`;
      for (const identity of identities) {
        if (seen.has(identity)) return `duplicate-row-identity:${table}`;
        seen.add(identity);
      }
    }
  }
  const categoryIds = new Set(
    data.tool_categories.map(
      (row) => (row as Record<string, unknown>).id,
    ),
  );
  for (const row of data.pdf_tools) {
    const categoryId = (row as Record<string, unknown>).category_id;
    if (
      categoryId !== undefined &&
      categoryId !== null &&
      !categoryIds.has(categoryId)
    ) {
      return "dangling-category-id:pdf_tools";
    }
  }
  return null;
}

function makePlan(
  data: BackupData,
  counts: Record<BackupTable, number>,
  checksumSha256: string,
): RestorePlan {
  return {
    checksumSha256,
    counts,
    totalRows: Object.values(counts).reduce((a, b) => a + b, 0),
    steps: [
      ...RESTORE_DELETE_ORDER.map((table) => ({
        action: "delete" as const,
        table,
        rows: null,
      })),
      ...RESTORE_INSERT_ORDER.map((table) => ({
        action: "insert" as const,
        table,
        rows: counts[table],
      })),
    ],
    data: structuredClone(data),
  };
}

// Verify (format, version, exact tables, counts, SHA-256 checksum via the
// existing preview gate) and build the ordered plan. Writes nothing.
export async function planRestore(
  payload: unknown,
): Promise<RestorePlanResult> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "invalid-payload" };
  }
  if (
    new TextEncoder().encode(canonicalJson(payload)).length >
    BACKUP_PREVIEW_MAX_BYTES
  ) {
    return { ok: false, reason: "payload-too-large" };
  }
  const preview = await summarizeBackupPreview(payload);
  if (!preview.ok) return { ok: false, reason: preview.reason };
  const data = (payload as { data: BackupData }).data;
  const rowProblem = validateRestoreRows(data);
  if (rowProblem) return { ok: false, reason: rowProblem };
  return {
    ok: true,
    plan: makePlan(data, preview.counts, preview.checksumSha256),
  };
}

// Apply against the injected store only. Order is fail-closed:
// verified preview -> exact typed RESTORE -> safety snapshot of current
// data (built and re-verified) -> replace. Any failure before replace
// writes nothing; a replace failure attempts rollback to the safety
// snapshot and reports honestly if rollback also fails. Re-applying the
// same backup is a no-op (idempotent).
export async function applyRestoreSynthetic(
  payload: unknown,
  store: RestoreStore,
  options: { typed: string; safetyCreatedAt: string },
): Promise<RestoreApplyResult> {
  const planned = await planRestore(payload);
  if (!planned.ok) {
    return { ok: false, reason: planned.reason, safetyChecksumSha256: null };
  }
  const typedGate = validateRestoreConfirmation({
    typed: options.typed,
    previewOk: true,
    safetySnapshotOk: true,
  });
  if (!typedGate.ok) {
    return { ok: false, reason: typedGate.reason, safetyChecksumSha256: null };
  }

  const current = await store.readAll();
  if (canonicalJson(current) === canonicalJson(planned.plan.data)) {
    return {
      ok: true,
      status: "already-restored",
      totalRows: planned.plan.totalRows,
      safetyChecksumSha256: null,
    };
  }

  const safety = await buildAdminBackup(current, options.safetyCreatedAt);
  const safetyPreview = await summarizeBackupPreview(safety);
  const gate = validateRestoreConfirmation({
    typed: options.typed,
    previewOk: true,
    safetySnapshotOk: safetyPreview.ok,
  });
  if (!gate.ok) {
    return {
      ok: false,
      reason: gate.reason,
      safetyChecksumSha256: safety.checksumSha256,
    };
  }

  try {
    await store.replaceAll(structuredClone(planned.plan.data), planned.plan);
    const written = await store.readAll();
    if (canonicalJson(written) !== canonicalJson(planned.plan.data)) {
      throw new Error("post-write verification mismatch");
    }
  } catch {
    // Rollback restores the safety snapshot exactly as read, without
    // re-running candidate row validation on data that was already live.
    const rollbackPlan = makePlan(
      current,
      safety.counts as Record<BackupTable, number>,
      safety.checksumSha256,
    );
    try {
      await store.replaceAll(structuredClone(current), rollbackPlan);
      const rolledBack = await store.readAll();
      if (canonicalJson(rolledBack) !== canonicalJson(current)) {
        throw new Error("rollback verification mismatch");
      }
    } catch {
      return {
        ok: false,
        reason: "apply-failed-rollback-failed",
        safetyChecksumSha256: safety.checksumSha256,
      };
    }
    return {
      ok: false,
      reason: "apply-failed-rolled-back",
      safetyChecksumSha256: safety.checksumSha256,
    };
  }

  return {
    ok: true,
    status: "restored",
    totalRows: planned.plan.totalRows,
    safetyChecksumSha256: safety.checksumSha256,
  };
}
