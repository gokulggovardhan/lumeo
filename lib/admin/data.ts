import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { AdminRole } from "@/lib/admin/types";
import type {
  Announcement,
  AuditLog,
  FeedbackQuery,
  PdfTool,
  SeoSetting,
  SiteSetting,
  ToolCategory,
} from "@/lib/supabase/database.types";

type DataResult<T> = {
  data: T;
  error: string | null;
};

export type ToolWithCategory = PdfTool & {
  category_name: string | null;
  category_slug: string | null;
};

function safe<T>(data: T, error: unknown): DataResult<T> {
  return {
    data,
    error: error ? "Control Center data is temporarily unavailable." : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : null;
}

export async function getToolCategories(): Promise<DataResult<ToolCategory[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tool_categories")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  return safe((data ?? []) as ToolCategory[], error);
}

export async function getPdfTools(): Promise<DataResult<ToolWithCategory[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pdf_tools")
    .select("*, tool_categories(name, slug)")
    .order("name", { ascending: true });

  const tools = (data ?? []).map((row) => {
    const tool = row as PdfTool & { tool_categories?: { name?: string; slug?: string } | null };
    return {
      ...tool,
      category_name: tool.tool_categories?.name ?? null,
      category_slug: tool.tool_categories?.slug ?? null,
    };
  });

  return safe(tools, error);
}

export async function getAnnouncements(): Promise<DataResult<Announcement[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("announcements")
    .select("*")
    .order("created_at", { ascending: false });

  return safe((data ?? []) as Announcement[], error);
}

export async function getSeoSettings(): Promise<DataResult<SeoSetting[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seo_settings")
    .select("*")
    .order("route", { ascending: true });

  return safe((data ?? []) as SeoSetting[], error);
}

export async function getSiteSettings(): Promise<DataResult<SiteSetting[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_settings")
    .select("*")
    .order("key", { ascending: true });

  return safe((data ?? []) as SiteSetting[], error);
}

export type AuditLogFilters = {
  action?: string;
  entityType?: string;
  startDate?: string;
  endDate?: string;
};

export async function getAuditLogs(
  limit = 50,
  offset = 0,
  filters: AuditLogFilters = {},
): Promise<DataResult<AuditLog[]>> {
  const supabase = await createClient();
  let query = supabase
    .from("audit_logs")
    .select("id, actor_user_id, actor_role, action, entity_type, entity_id, summary, changes, created_at")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters.action) query = query.ilike("action", `%${filters.action}%`);
  if (filters.entityType) query = query.eq("entity_type", filters.entityType);
  if (filters.startDate) query = query.gte("created_at", filters.startDate);
  if (filters.endDate) query = query.lt("created_at", filters.endDate);

  const { data, error } = await query;

  return safe((data ?? []) as AuditLog[], error);
}

export async function resolveAdminEmails(userIds: string[]): Promise<Record<string, string>> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_admin_emails", { p_user_ids: uniqueIds });
  if (error || !Array.isArray(data)) return {};

  const map: Record<string, string> = {};
  for (const row of data) {
    if (isRecord(row)) {
      const userId = stringValue(row.user_id);
      const email = stringValue(row.email);
      if (userId && email) map[userId] = email;
    }
  }
  return map;
}

export type AdminMemberView = {
  userId: string;
  email: string | null;
  role: AdminRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastSignInAt: string | null;
};

function parseAdminMembers(value: unknown): AdminMemberView[] {
  if (!Array.isArray(value)) return [];
  const rows: AdminMemberView[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    const userId = stringValue(row.user_id);
    const role = row.role;
    if (!userId || (role !== "owner" && role !== "admin" && role !== "analyst")) continue;
    rows.push({
      userId,
      email: stringValue(row.email),
      role,
      isActive: row.is_active === true,
      createdAt: stringValue(row.created_at) ?? "",
      updatedAt: stringValue(row.updated_at) ?? "",
      lastSignInAt: stringValue(row.last_sign_in_at),
    });
  }
  return rows;
}

export async function getAdminMembers(): Promise<DataResult<AdminMemberView[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_admin_members");

  if (error) return safe([], error);
  return safe(parseAdminMembers(data), null);
}

export async function getFeedbackQueries(limit = 25, offset = 0): Promise<DataResult<FeedbackQuery[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("feedback_queries")
    .select("id, type, name, email, phone, subject, message, location, is_read, created_at")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    // The client only ever sees a generic "unavailable" message (safe() below
    // strips detail by design); the real cause -- most commonly the table
    // missing because a migration didn't apply -- goes to server logs only.
    console.error("getFeedbackQueries failed:", error.message);
  }

  return safe((data ?? []) as FeedbackQuery[], error);
}

export async function getUnreadInboxCount(): Promise<DataResult<number>> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("feedback_queries")
    .select("id", { count: "exact", head: true })
    .eq("is_read", false);

  if (error) {
    console.error("getUnreadInboxCount failed:", error.message);
  }

  return safe(count ?? 0, error);
}
