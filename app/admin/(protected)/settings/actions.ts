"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { auditedActionState } from "@/lib/admin/form-action";
import { canManageSettings } from "@/lib/admin/permissions";
import {
  BACKUP_PREVIEW_MAX_BYTES,
  BACKUP_TABLES,
  summarizeBackupPreview,
} from "@/lib/admin/backup";
import { createClient } from "@/lib/supabase/server";
import {
  errorState,
  formBoolean,
  formString,
  isAllowedSetting,
} from "@/lib/admin/validation";
import type { Json } from "@/lib/supabase/database.types";

function isEnabledValue(value: Json | null | undefined) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "enabled" in value &&
      value.enabled === true,
  );
}

function settingValue(key: string, formData: FormData): Json {
  if (key === "maintenance_mode") {
    return {
      enabled: formBoolean(formData, "value"),
      title: formString(formData, "maintenance_title", 100) || null,
      message: formString(formData, "maintenance_message", 500) || null,
    };
  }

  return { enabled: formBoolean(formData, "value") };
}

export async function updateSiteSetting(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageSettings(admin.role)) {
    return errorState("Only owners can manage workspace settings.");
  }

  const key = formString(formData, "key", 100);
  if (!isAllowedSetting(key)) {
    return errorState("That setting is not an active Lumeo control.");
  }

  const value = settingValue(key, formData);
  const enabled = isEnabledValue(value);
  const supabase = await createClient();

  if (key === "maintenance_mode" && enabled) {
    const { data: current, error: currentError } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();

    if (currentError) {
      return errorState("Maintenance mode state could not be verified.");
    }

    const wasEnabled = isEnabledValue(
      (current as { value?: Json } | null)?.value,
    );
    if (
      !wasEnabled &&
      formString(formData, "maintenance_confirmation", 30) !== "confirm-enable"
    ) {
      return errorState("Confirm Maintenance mode before enabling it.");
    }
  }

  const { error } = await supabase.from("site_settings").upsert({
    key,
    value,
    description: formString(formData, "description", 240) || null,
    // Both exposed controls are intentionally consumed by public RPC/proxy
    // paths, so their rows must remain public-readable through those
    // constrained interfaces.
    is_public: true,
    updated_by: admin.userId,
    updated_at: new Date().toISOString(),
  });

  if (error) return errorState("Setting could not be saved.");

  const audit = await writeAuditLog({
    action: "setting.update",
    entityType: "site_setting",
    entityId: key,
    summary:
      key === "maintenance_mode"
        ? `${enabled ? "Enabled" : "Disabled"} maintenance mode.`
        : `Updated live setting ${key}.`,
    changes: { key, enabled },
  });

  revalidatePath("/admin/settings");
  if (key === "public_analytics_enabled") {
    revalidatePath("/");
    revalidatePath("/pdf-tools");
  }

  // maintenance_mode is evaluated by proxy.ts against live database state,
  // so the next public request reflects the new value without a page cache
  // invalidation step.
  return auditedActionState("Setting saved.", audit.ok);
}

// Restore-preview (verify-only): owner uploads a Backup now JSON file; it
// is parsed and verified (exact 5 tables, counts, SHA-256) and summarized.
// Nothing is restored or changed — no table writes happen here. Stored
// backups and restore remain disabled until the storage step.
export async function previewBackupFile(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageSettings(admin.role)) {
    return errorState("Only owners can preview a backup file.");
  }

  const file = formData.get("backup_file");
  if (!(file instanceof File) || file.size === 0) {
    return errorState("Choose a Backup now JSON file to preview.");
  }
  if (file.size > BACKUP_PREVIEW_MAX_BYTES) {
    return errorState(
      "That file is larger than the 5 MB preview limit. Nothing was changed.",
    );
  }

  const preview = await summarizeBackupPreview(await file.text(), file.size);

  // Audit every preview attempt (result only — never file name or content).
  // Like Backup now download, a successful preview is audit-gated: if the
  // audit log cannot be recorded, the preview is not shown.
  const audit = await writeAuditLog({
    action: "backup_preview",
    entityType: "admin_backup",
    entityId: preview.ok ? preview.createdAt : null,
    summary: preview.ok
      ? `Owner previewed admin backup file (${preview.totalRows} rows, checksum ${preview.checksumPrefix}). Preview only; nothing restored or changed.`
      : `Owner backup file preview rejected (${preview.reason}). Nothing restored or changed.`,
    changes: preview.ok
      ? {
          ok: true,
          totalRows: preview.totalRows,
          checksumPrefix: preview.checksumPrefix,
        }
      : { ok: false, reason: preview.reason },
  });

  if (!preview.ok) {
    return errorState(
      `That file is not a valid Lumeo admin backup (${preview.reason}). Nothing was restored or changed.`,
    );
  }
  if (!audit.ok) {
    return errorState(
      "Preview blocked: the audit log could not be recorded, so the preview was not shown. Nothing was restored or changed.",
    );
  }

  const counts = BACKUP_TABLES.map(
    (table) => `${table} ${preview.counts[table]}`,
  ).join(", ");
  return {
    ok: true,
    message: `Preview only — nothing was restored or changed. Backup created ${preview.createdAt}. Rows: ${counts} (total ${preview.totalRows}). SHA-256 ${preview.checksumPrefix}… verified.`,
  };
}

// Stored backups (existing Supabase, owner-approved 2026-12-26). Manual
// store + delete are owner-only and audit-gated in effect: a failed audit
// is reported honestly via auditedActionState. Actual restore is NOT
// enabled here; preview + type-RESTORE + safety snapshot gate is designed
// and unit-tested, restore writes wait for synthetic proof on live storage.
export async function storeBackupNow() {
  const admin = await requireAdmin();
  if (!canManageSettings(admin.role)) {
    return errorState("Only owners can store a backup.");
  }
  const { storeManualBackup } = await import("@/lib/admin/backup-store");
  const stored = await storeManualBackup(admin.userId);
  if (!stored.ok) {
    return errorState(
      stored.reason === "source-unavailable"
        ? "Backup unavailable: a data source could not be read. No partial backup was stored."
        : "Stored backup unavailable: storage is not activated yet. Manual Backup now download still works.",
    );
  }
  const audit = await writeAuditLog({
    action: "backup_stored",
    entityType: "admin_backup",
    entityId: stored.id,
    summary: `Owner stored manual admin backup (${stored.totalRows} rows, checksum ${stored.checksumPrefix}).`,
  });
  revalidatePath("/admin/settings");
  return auditedActionState(
    `Backup stored (${stored.totalRows} rows, checksum ${stored.checksumPrefix}…).`,
    audit.ok,
  );
}

export async function deleteStoredBackupAction(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageSettings(admin.role)) {
    return errorState("Only owners can delete a stored backup.");
  }
  const id = formString(formData, "backup_id", 40);
  const { deleteStoredBackup } = await import("@/lib/admin/backup-store");
  if (!(await deleteStoredBackup(id))) {
    return errorState("Stored backup could not be deleted. Nothing was changed.");
  }
  const audit = await writeAuditLog({
    action: "backup_stored_delete",
    entityType: "admin_backup",
    entityId: id,
    summary: "Owner deleted a stored admin backup.",
  });
  revalidatePath("/admin/settings");
  return auditedActionState("Stored backup deleted.", audit.ok);
}
