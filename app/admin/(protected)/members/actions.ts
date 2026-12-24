"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { auditedActionState } from "@/lib/admin/form-action";
import { canManageMembers } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { captureServerError } from "@/lib/errors/server";
import { getAdminMembers } from "@/lib/admin/data";
import { errorState, formBoolean, formString } from "@/lib/admin/validation";

const allowedRoles = new Set(["owner", "admin", "analyst"]);

export async function addAdminMember(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageMembers(admin.role)) return errorState("Only owners can manage administrators.");

  const email = formString(formData, "email", 254).toLocaleLowerCase();
  const role = formString(formData, "role", 20);
  if (!email || !email.includes("@")) return errorState("Enter a valid email address.");
  if (!allowedRoles.has(role)) return errorState("Choose a valid role.");

  const members = await getAdminMembers();
  if (members.error) {
    return errorState("Administrator membership could not be verified. Try again later.");
  }
  if (members.data.some((member) => member.email?.toLocaleLowerCase() === email)) {
    return errorState("That account is already an administrator. Update its existing membership below.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_admin_member", { p_email: email, p_role: role });

  if (error) {
    void captureServerError({
      message: error.message,
      route: "/admin/members",
      component: "addAdminMember",
      source: "server_action",
      severity: "medium",
    });
    return errorState("Could not add that administrator.");
  }

  const audit = await writeAuditLog({
    action: "admin_member.add",
    entityType: "admin_member",
    entityId: typeof data === "object" && data && "user_id" in data ? String((data as { user_id: unknown }).user_id) : email,
    summary: `Added ${email} as ${role}.`,
    changes: { email, role },
  });
  revalidatePath("/admin/members");
  return auditedActionState(`${email} added as ${role}.`, audit.ok);
}

export async function updateAdminMember(formData: FormData) {
  const admin = await requireAdmin();
  if (!canManageMembers(admin.role)) return errorState("Only owners can manage administrators.");

  const userId = formString(formData, "user_id", 80);
  const role = formString(formData, "role", 20);
  const isActive = formBoolean(formData, "is_active");
  if (!userId) return errorState("Choose a valid administrator.");
  if (!allowedRoles.has(role)) return errorState("Choose a valid role.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_admin_member", {
    p_user_id: userId,
    p_role: role,
    p_is_active: isActive,
  });

  if (error) {
    void captureServerError({
      message: error.message,
      route: "/admin/members",
      component: "updateAdminMember",
      source: "server_action",
      severity: "medium",
    });
    return errorState("Could not update that administrator.");
  }

  const audit = await writeAuditLog({
    action: "admin_member.update",
    entityType: "admin_member",
    entityId: userId,
    summary: `Updated administrator to ${role}${isActive ? "" : " (deactivated)"}.`,
    changes: { role, is_active: isActive },
  });
  revalidatePath("/admin/members");
  return auditedActionState("Administrator updated.", audit.ok);
}
