"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { auditedActionState } from "@/lib/admin/form-action";
import { canManageTools } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  errorState,
  formBoolean,
  formString,
  validateToolStatus,
} from "@/lib/admin/validation";

// One form per table row (see app/admin/(protected)/tools/page.tsx) instead
// of four independent forms -- category, status, maintenance message, and
// enabled all save together with a single click, and one audit log entry,
// rather than requiring four separate saves per tool. Tool order is
// automatic (alphabetical) everywhere now, not admin-editable.
export async function updateTool(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageTools(admin.role)) return errorState("You do not have permission to update tools.");

  const id = formString(formData, "id", 80);
  const categoryId = formString(formData, "category_id", 80) || null;
  const status = formString(formData, "status", 40);
  const maintenanceMessage = formString(formData, "maintenance_message", 300);
  const isEnabled = formBoolean(formData, "is_enabled");

  if (!id) return errorState("Choose a valid tool.");
  if (!validateToolStatus(status)) return errorState("Choose a valid tool status.");

  const supabase = await createClient();
  const { data: updatedTool, error } = await supabase
    .from("pdf_tools")
    .update({
      category_id: categoryId,
      status,
      maintenance_message: maintenanceMessage || null,
      is_enabled: isEnabled,
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error || !updatedTool) return errorState("Tool could not be updated.");

  const audit = await writeAuditLog({
    action: "tool.update",
    entityType: "pdf_tool",
    entityId: id,
    summary: "Updated a PDF tool's catalog controls.",
    changes: {
      category_id: categoryId,
      status,
      is_enabled: isEnabled,
      maintenance_message: maintenanceMessage || null,
    },
  });
  revalidatePath("/admin/tools");
  // getToolBlockedState/resolveLumeoTools read this row through
  // getPublicPdfCatalog/getPublicHomepageTools, unstable_cache entries with
  // a 24-hour revalidate (KV free-tier puts budget, 2026-12-20) --
  // revalidatePath alone doesn't reach that cache entry (it only re-renders
  // the two admin routes above), so without this tag every live tool page,
  // the nav, and the homepage tiles kept serving the pre-update
  // status/enabled/maintenance state for up to 24 hours after a save.
  // updateTag (not revalidateTag) gives read-your-own-writes semantics from
  // within this Server Action -- the admin sees the effect on the very next
  // page load, not just eventually.
  updateTag("public-pdf-catalog");
  updateTag("public-homepage-tools");
  return auditedActionState("Tool updated.", audit.ok);
}
