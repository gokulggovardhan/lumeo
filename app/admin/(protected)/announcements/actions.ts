"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { auditedActionState } from "@/lib/admin/form-action";
import { canManageAnnouncements } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { istInputValueToUtcIso } from "@/lib/admin/timezone";
import {
  errorState,
  formBoolean,
  formString,
  validateAnnouncementSchedule,
  validateLinkUrl,
} from "@/lib/admin/validation";

const tones = new Set(["information", "success", "warning", "maintenance"]);

export async function saveAnnouncement(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageAnnouncements(admin.role)) return errorState("You do not have permission to manage announcements.");

  const id = formString(formData, "id", 80);
  const title = formString(formData, "title", 140);
  const message = formString(formData, "message", 500);
  const tone = formString(formData, "tone", 40);
  const linkLabel = formString(formData, "link_label", 80) || null;
  const linkUrl = formString(formData, "link_url", 240) || null;
  // Raw values are IST wall-clock strings from a datetime-local input
  // ("YYYY-MM-DDTHH:mm") -- validated against each other in that form, then
  // converted to UTC instants only for storage.
  const startsAtRaw = formString(formData, "starts_at", 80) || null;
  const endsAtRaw = formString(formData, "ends_at", 80) || null;
  const isActive = formBoolean(formData, "is_active");

  if (!title || !message || !tones.has(tone)) return errorState("Enter a title, message, and valid tone.");
  if (Boolean(linkLabel) !== Boolean(linkUrl)) {
    return errorState("Add both a link label and link URL, or leave both blank.");
  }
  if (!validateLinkUrl(linkUrl ?? "")) return errorState("Announcement links must begin with / or https://.");
  if (!validateAnnouncementSchedule(startsAtRaw ?? "", endsAtRaw ?? "")) {
    return errorState("Use valid schedule times, with the end after the start.");
  }

  const startsAt = startsAtRaw ? istInputValueToUtcIso(startsAtRaw) : null;
  const endsAt = endsAtRaw ? istInputValueToUtcIso(endsAtRaw) : null;

  const supabase = await createClient();
  const payload = {
    title,
    message,
    tone,
    link_label: linkLabel,
    link_url: linkUrl,
    starts_at: startsAt,
    ends_at: endsAt,
    is_active: isActive,
    updated_by: admin.userId,
  };
  const { error } = id
    ? await supabase.from("announcements").update(payload).eq("id", id)
    : await supabase.from("announcements").insert({ ...payload, created_by: admin.userId });

  if (error) return errorState("Announcement could not be saved.");

  const audit = await writeAuditLog({
    action: id ? "announcement.update" : "announcement.create",
    entityType: "announcement",
    entityId: id || title,
    summary: id ? "Updated an announcement." : "Created an announcement.",
    changes: { tone, is_active: isActive },
  });
  revalidatePath("/admin/announcements");
  return auditedActionState("Announcement saved.", audit.ok);
}

export async function deleteAnnouncement(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageAnnouncements(admin.role)) return errorState("You do not have permission to manage announcements.");

  const id = formString(formData, "id", 80);
  if (!id) return errorState("Choose a valid announcement.");

  const supabase = await createClient();
  const { error } = await supabase.from("announcements").delete().eq("id", id);

  if (error) return errorState("Announcement could not be deleted.");

  const audit = await writeAuditLog({
    action: "announcement.delete",
    entityType: "announcement",
    entityId: id,
    summary: "Deleted an announcement.",
    changes: { id },
  });
  revalidatePath("/admin/announcements");
  return auditedActionState("Announcement deleted.", audit.ok);
}

export async function toggleAnnouncement(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageAnnouncements(admin.role)) return errorState("You do not have permission to manage announcements.");

  const id = formString(formData, "id", 80);
  const isActive = formBoolean(formData, "is_active");
  if (!id) return errorState("Choose a valid announcement.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("announcements")
    .update({ is_active: isActive, updated_by: admin.userId })
    .eq("id", id);

  if (error) return errorState("Announcement could not be updated.");

  const audit = await writeAuditLog({
    action: "announcement.toggle",
    entityType: "announcement",
    entityId: id,
    summary: isActive ? "Activated an announcement." : "Deactivated an announcement.",
    changes: { is_active: isActive },
  });
  revalidatePath("/admin/announcements");
  return auditedActionState("Announcement updated.", audit.ok);
}
