import Link from "next/link";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFormField } from "@/components/admin/AdminFormField";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminSectionCard } from "@/components/admin/AdminSectionCard";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminSubmitButton } from "@/components/admin/AdminSubmitButton";
import { requireAdmin } from "@/lib/admin/auth";
import { resolveAnnouncementStatus, type AnnouncementDisplayStatus } from "@/lib/admin/announcement-status";
import { getAnnouncements } from "@/lib/admin/data";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { canManageAnnouncements } from "@/lib/admin/permissions";
import { formatAdminDateTime, utcIsoToIstInputValue } from "@/lib/admin/timezone";
import { deleteAnnouncement, saveAnnouncement, toggleAnnouncement } from "@/app/admin/(protected)/announcements/actions";

const statusLabel: Record<AnnouncementDisplayStatus, string> = {
  inactive: "Inactive",
  scheduled: "Scheduled",
  live: "Live",
  expired: "Expired",
};

const statusTone: Record<AnnouncementDisplayStatus, "success" | "warning" | "neutral"> = {
  inactive: "neutral",
  scheduled: "warning",
  live: "success",
  expired: "neutral",
};

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams?: Promise<{ edit?: string }>;
}) {
  const admin = await requireAdmin();
  const announcements = await getAnnouncements();
  const canEdit = canManageAnnouncements(admin.role);
  const params = (await searchParams) ?? {};

  if (announcements.error) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Messaging"
          title="Announcements"
          description="Public announcement records and schedules."
        />
        <AdminEmptyState
          title="Announcements are unavailable"
          description="Current announcement state could not be verified, so changes are disabled until the data service recovers."
        />
      </div>
    );
  }
  const editing = params.edit ? announcements.data.find((item) => item.id === params.edit) : null;

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Messaging"
        title="Announcements"
        description="Calm public messages with scheduling and link validation. Active announcements render live as a banner across the public site."
      />
      {canEdit && (
        <AdminSectionCard
          title={editing ? `Edit "${editing.title}"` : "Create announcement"}
          description="Keep messages concise and avoid urgent marketing language. Start/end times are IST (Asia/Kolkata)."
        >
          <AdminActionForm action={saveAnnouncement} className="grid gap-4 md:grid-cols-2">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <AdminFormField label="Title" name="title" defaultValue={editing?.title ?? ""} />
            <label className="block text-sm font-semibold text-[var(--text-primary)]">
              Tone
              <select name="tone" defaultValue={editing?.tone ?? "information"} className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base sm:text-sm">
                {["information", "success", "warning", "maintenance"].map((tone) => (
                  <option key={tone} value={tone}>{tone}</option>
                ))}
              </select>
            </label>
            <AdminFormField label="Message" name="message" defaultValue={editing?.message ?? ""} />
            <AdminFormField label="Link label" name="link_label" defaultValue={editing?.link_label ?? ""} />
            <AdminFormField label="Link URL" name="link_url" defaultValue={editing?.link_url ?? ""} help="Must begin with / or https://." />
            <AdminFormField label="Starts at (IST)" name="starts_at" type="datetime-local" defaultValue={utcIsoToIstInputValue(editing?.starts_at ?? null)} />
            <AdminFormField label="Ends at (IST)" name="ends_at" type="datetime-local" defaultValue={utcIsoToIstInputValue(editing?.ends_at ?? null)} />
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-[var(--text-primary)]">
              <input type="checkbox" name="is_active" defaultChecked={editing ? editing.is_active : true} className="h-4 w-4" />
              Active (shows on lumeo.in immediately, unless scheduled otherwise)
            </label>
            <div className="flex items-center gap-3 md:col-span-2">
              <AdminSubmitButton pendingLabel="Saving announcement...">{editing ? "Save changes" : "Create announcement"}</AdminSubmitButton>
              {editing && (
                <Link href="/admin/announcements" className="text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                  Cancel edit
                </Link>
              )}
            </div>
          </AdminActionForm>
        </AdminSectionCard>
      )}
      <AdminSectionCard title="Announcement records" description={canEdit ? "Owner and admin roles can edit or activate messages." : "Analyst access is read-only."}>
        <AdminDataTable
          columns={["Title", "Tone", "State", "Schedule (IST)", "Link", "Action"]}
          rows={announcements.data.map((announcement) => {
            const status = resolveAnnouncementStatus({
              isActive: announcement.is_active,
              startsAt: announcement.starts_at,
              endsAt: announcement.ends_at,
            });

            return [
              <div key="title"><p className="font-semibold text-[var(--text-primary)]">{announcement.title}</p><p className="text-xs text-[var(--text-subtle)]">{announcement.message}</p></div>,
              announcement.tone,
              <AdminStatusBadge key="state" tone={statusTone[status]}>{statusLabel[status]}</AdminStatusBadge>,
              `${announcement.starts_at ? formatAdminDateTime(announcement.starts_at) : "Anytime"} - ${announcement.ends_at ? formatAdminDateTime(announcement.ends_at) : "No end"}`,
              announcement.link_url ? `${announcement.link_label}: ${announcement.link_url}` : "None",
              canEdit ? (
              <div key="actions" className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/announcements?edit=${announcement.id}`}
                  className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-subtle)]"
                >
                  Edit
                </Link>
                <AdminActionForm action={toggleAnnouncement}>
                  <input type="hidden" name="id" value={announcement.id} />
                  <input type="hidden" name="is_active" value={announcement.is_active ? "false" : "true"} />
                  <AdminSubmitButton variant="secondary" pendingLabel="Updating...">{announcement.is_active ? "Deactivate" : "Activate"}</AdminSubmitButton>
                </AdminActionForm>
                <AdminActionForm action={deleteAnnouncement}>
                  <input type="hidden" name="id" value={announcement.id} />
                  <AdminSubmitButton variant="danger" pendingLabel="Deleting..." confirmMessage={`Delete "${announcement.title}"? This cannot be undone.`}>
                    Delete
                  </AdminSubmitButton>
                </AdminActionForm>
              </div>
              ) : "Read-only",
            ];
          })}
          empty={<AdminEmptyState title="No announcements" description="Announcements will appear here when they are created." />}
        />
      </AdminSectionCard>
    </div>
  );
}
