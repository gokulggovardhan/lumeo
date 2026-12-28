import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFormField } from "@/components/admin/AdminFormField";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminSectionCard } from "@/components/admin/AdminSectionCard";
import { AdminSubmitButton } from "@/components/admin/AdminSubmitButton";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { MaintenanceModeSubmitButton } from "@/components/admin/MaintenanceModeSubmitButton";
import { requireAdmin } from "@/lib/admin/auth";
import { getSiteSettings } from "@/lib/admin/data";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { canManageSettings } from "@/lib/admin/permissions";
import { formatAdminDate } from "@/lib/admin/timezone";
import {
  deleteStoredBackupAction,
  previewBackupFile,
  storeBackupNow,
  updateSiteSetting,
} from "@/app/admin/(protected)/settings/actions";
import { listStoredBackups } from "@/lib/admin/backup-store";

const liveSettings = [
  [
    "maintenance_mode",
    "Maintenance mode",
    "When enabled, every public route shows the maintenance page. /admin stays reachable so you can turn it back off.",
  ],
  [
    "public_analytics_enabled",
    "Public analytics",
    "Enables privacy-preserving product-use events. Do Not Track is still respected.",
  ],
] as const satisfies ReadonlyArray<readonly [string, string, string]>;

const liveSettingKeys = new Set<string>(liveSettings.map(([key]) => key));

function settingMessageValue(value: unknown, field: "title" | "message") {
  if (value && typeof value === "object" && field in value) {
    const text = (value as { title?: unknown; message?: unknown })[field];
    return typeof text === "string" ? text : "";
  }
  return "";
}

function isEnabled(value: unknown) {
  return Boolean(
    value &&
      typeof value === "object" &&
      "enabled" in value &&
      (value as { enabled?: unknown }).enabled === true,
  );
}

function settingImpact(key: string, enabled: boolean) {
  if (key === "maintenance_mode") {
    return enabled
      ? "Public visitors see the maintenance experience; Admin access remains available."
      : "Public routes operate normally."
  }
  return enabled
    ? "Privacy-preserving public analytics events may be accepted when Do Not Track is off."
    : "Public analytics collection remains off and event recording defaults to disabled."
}

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const settings = await getSiteSettings();
  const canEdit = canManageSettings(admin.role);
  const storedBackups = canEdit ? await listStoredBackups() : { available: false as const, items: [] };

  if (settings.error) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Owner controls"
          title="Settings"
          description="Only controls that change live Lumeo behavior are exposed here."
        />
        <AdminEmptyState
          title="Live settings are unavailable"
          description="Current values could not be verified, so changes are disabled to avoid overwriting unknown production state."
        />
      </div>
    );
  }

  const visibleSettings = settings.data.filter((setting) =>
    liveSettingKeys.has(setting.key),
  );
  const settingMap = new Map(
    visibleSettings.map((setting) => [setting.key, setting]),
  );

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Owner controls"
        title="Settings"
        description="Only controls that change live Lumeo behavior are exposed here. Backup & Restore is at the bottom of this page."
        meta={
          <a
            href="#backup"
            className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-white px-4 text-sm font-semibold text-[var(--text-secondary)] hover:border-[var(--border-premium)] hover:text-[var(--text-primary)]"
          >
            Backup &amp; Restore ↓
          </a>
        }
      />

      {canEdit ? (
        <AdminSectionCard
          title="Live controls"
          description="Owner-only controls. Changes take effect on the public site after saving."
        >
          <div className="grid gap-4 lg:grid-cols-2">
            {liveSettings.map(([key, label, description]) => {
              const current = settingMap.get(key);
              const enabled = isEnabled(current?.value);
              const isMaintenanceMode = key === "maintenance_mode";

              return (
                <AdminActionForm
                  key={key}
                  aria-label={`${label} setting`}
                  action={updateSiteSetting}
                  className={`rounded-2xl border p-4 ${
                    isMaintenanceMode && enabled
                      ? "border-[var(--border-danger)] bg-[var(--surface-danger)]/10"
                      : "border-[var(--border-subtle)] bg-[var(--surface-elevated)]"
                  }`}
                >
                  <input type="hidden" name="key" value={key} />
                  <input type="hidden" name="description" value={description} />

                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {label}
                    </p>
                    <AdminStatusBadge tone={enabled ? (isMaintenanceMode ? "danger" : "success") : "neutral"}>
                      {enabled
                        ? isMaintenanceMode
                          ? "Live: site is down for visitors"
                          : "Enabled"
                        : "Disabled"}
                    </AdminStatusBadge>
                  </div>

                  <p className="mt-1 text-xs leading-5 text-[var(--text-subtle)]">
                    {description}
                  </p>
                  <p className="mt-2 rounded-xl bg-[rgba(var(--lumeo-paper-rgb),0.035)] px-3 py-2 text-xs leading-5 text-[var(--text-muted)]">
                    Current effect: {settingImpact(key, enabled)}
                  </p>

                  <label className="mt-3 flex min-h-11 items-center gap-3 text-sm font-semibold text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      name="value"
                      defaultChecked={enabled}
                      className="h-4 w-4"
                    />
                    Enabled
                  </label>

                  {isMaintenanceMode ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <AdminFormField
                        label="Title (optional)"
                        name="maintenance_title"
                        defaultValue={settingMessageValue(
                          current?.value,
                          "title",
                        )}
                        help="Defaults to “Under maintenance” if left blank."
                      />
                      <AdminFormField
                        label="Message (optional)"
                        name="maintenance_message"
                        defaultValue={settingMessageValue(
                          current?.value,
                          "message",
                        )}
                        help="Defaults to a short standard message if left blank."
                      />
                    </div>
                  ) : null}

                  {isMaintenanceMode ? (
                    <MaintenanceModeSubmitButton wasEnabled={enabled} />
                  ) : (
                    <AdminSubmitButton pendingLabel="Saving...">
                      Save
                    </AdminSubmitButton>
                  )}
                </AdminActionForm>
              );
            })}
          </div>
        </AdminSectionCard>
      ) : null}

      <AdminSectionCard
        title="Current state"
        description={
          canEdit
            ? "Only live, operator-facing settings are shown."
            : "Your access is read-only."
        }
      >
        <AdminDataTable
          columns={["Control", "State", "Updated (IST)"]}
          rows={visibleSettings.map((setting) => [
            liveSettings.find(([key]) => key === setting.key)?.[1] ??
              setting.key,
            isEnabled(setting.value) ? "Enabled" : "Disabled",
            formatAdminDate(setting.updated_at),
          ])}
          empty={
            <AdminEmptyState
              title="No live settings stored"
              description="Save a live control above to create its database value."
            />
          }
        />
      </AdminSectionCard>

      <div id="backup" className="scroll-mt-24">
      <AdminSectionCard
        title="Backup & Restore"
        description="Admin-managed data only: tool catalog, announcements, SEO overrides and site settings. User documents, passwords and secrets are never included."
      >
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[rgba(var(--lumeo-paper-rgb),0.03)] p-4">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Backup now is live for the owner
          </p>
          <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
            Downloads one checksummed JSON file of the tool catalog,
            announcements, SEO overrides and site settings. If any source
            cannot be read, no partial file is created. Every download is
            audit-logged.
          </p>
          {canEdit ? (
            <a
              href="/admin/settings/backup"
              className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-[var(--text-primary)] px-4 text-sm font-semibold text-[var(--surface-elevated)]"
            >
              Backup now
            </a>
          ) : (
            <p className="mt-2 text-xs font-semibold text-[var(--text-muted)]">
              Owner access is required to download a backup.
            </p>
          )}
          {canEdit ? (
            <AdminActionForm
              aria-label="Preview backup file"
              action={previewBackupFile}
              className="mt-4 border-t border-[var(--border-hairline)] pt-4"
            >
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Preview a backup file
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                Upload a Backup now JSON file (5 MB max) to verify its exact
                tables, row counts and SHA-256 checksum. Preview only —
                nothing is restored or changed. Actual restore is not
                enabled yet. Every preview is audit-logged.
              </p>
              <label className="mt-3 block text-xs font-semibold text-[var(--text-primary)]">
                Backup JSON file
                <input
                  type="file"
                  name="backup_file"
                  accept=".json,application/json"
                  required
                  className="mt-1 block min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </label>
              <div className="mt-3">
                <AdminSubmitButton pendingLabel="Checking...">
                  Preview backup file
                </AdminSubmitButton>
              </div>
            </AdminActionForm>
          ) : null}
          <div className="mt-4 border-t border-[var(--border-hairline)] pt-4">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Stored backups
            </p>
            <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
              Stored in the existing Supabase at ₹0. Daily automatic backup
              keeps 7 daily + 12 monthly; manual backups are kept until you
              delete them. Actual restore is not enabled yet — it needs
              owner-approved safety gates (preview, type-RESTORE, safety
              snapshot) first.
            </p>
            {canEdit && storedBackups.available ? (
              <>
                <AdminActionForm aria-label="Store backup now" action={storeBackupNow} className="mt-3">
                  <AdminSubmitButton pendingLabel="Storing...">
                    Store backup now
                  </AdminSubmitButton>
                </AdminActionForm>
                {storedBackups.items.length ? (
                  <ul className="mt-3 space-y-2">
                    {storedBackups.items.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-primary)]">{item.kind}</span>
                        <span>{formatAdminDate(item.createdAt)}</span>
                        <span>{item.totalRows} rows</span>
                        <span>SHA-256 {item.checksumPrefix}…</span>
                        <a href={`/admin/settings/backup?stored=${item.id}`} className="font-semibold text-[var(--text-primary)] underline">
                          Download
                        </a>
                        <AdminActionForm aria-label="Delete stored backup" action={deleteStoredBackupAction}>
                          <input type="hidden" name="backup_id" value={item.id} />
                          <button type="submit" className="min-h-11 font-semibold text-[var(--text-primary)] underline">
                            Delete
                          </button>
                        </AdminActionForm>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    No stored backups yet. Store one now, or the daily
                    automatic backup will create the first.
                  </p>
                )}
              </>
            ) : canEdit ? (
              <p className="mt-2 text-xs font-semibold text-[var(--text-muted)]">
                Stored backup storage is approved but not activated yet: the
                database migration still has to be applied. Backup now
                download and preview above already work.
              </p>
            ) : null}
          </div>
        </div>
      </AdminSectionCard>
      </div>
    </div>
  );
}
