import type { AdminRole } from "@/lib/admin/types";

// Admin D navigation (owner-approved roadmap): the 11 Admin pages are
// grouped under exactly six top-level sections — Overview, Inbox, Tools,
// Content, Insights, System. Every existing route and function is
// preserved; only the navigation grouping changed. Owner-only pages
// (Administrators, Settings) stay role-gated inside System.
export type AdminNavSectionId =
  | "overview"
  | "inbox"
  | "tools"
  | "content"
  | "insights"
  | "system";

export type AdminNavItem = {
  label: string;
  href: string;
  icon: string;
  section: AdminNavSectionId;
  roles?: AdminRole[];
};

export type AdminNavSection = {
  id: AdminNavSectionId;
  label: string;
  href: string;
  icon: string;
  items: AdminNavItem[];
};

export const adminNavigation: AdminNavItem[] = [
  { label: "Overview", href: "/admin", icon: "overview", section: "overview" },
  { label: "Inbox", href: "/admin/inbox", icon: "inbox", section: "inbox" },
  { label: "Tools", href: "/admin/tools", icon: "tools", section: "tools" },
  { label: "Announcements", href: "/admin/announcements", icon: "announcements", section: "content" },
  { label: "SEO", href: "/admin/seo", icon: "seo", section: "content" },
  { label: "Analytics", href: "/admin/analytics", icon: "analytics", section: "insights" },
  { label: "Health", href: "/admin/health", icon: "health", section: "system" },
  { label: "Errors", href: "/admin/errors", icon: "errors", section: "system" },
  { label: "Audit Log", href: "/admin/audit", icon: "audit", section: "system" },
  { label: "Administrators", href: "/admin/members", icon: "members", section: "system", roles: ["owner"] },
  { label: "Settings", href: "/admin/settings", icon: "settings", section: "system", roles: ["owner"] },
];

const sectionOrder: ReadonlyArray<{
  id: AdminNavSectionId;
  label: string;
  href: string;
  icon: string;
}> = [
  { id: "overview", label: "Overview", href: "/admin", icon: "overview" },
  { id: "inbox", label: "Inbox", href: "/admin/inbox", icon: "inbox" },
  { id: "tools", label: "Tools", href: "/admin/tools", icon: "tools" },
  { id: "content", label: "Content", href: "/admin/announcements", icon: "announcements" },
  { id: "insights", label: "Insights", href: "/admin/analytics", icon: "analytics" },
  { id: "system", label: "System", href: "/admin/health", icon: "health" },
];

export function visibleAdminNavigation(role: AdminRole | null): AdminNavItem[] {
  return adminNavigation.filter((item) => !item.roles || (role !== null && item.roles.includes(role)));
}

export function sectionedAdminNavigation(role: AdminRole | null): AdminNavSection[] {
  const visible = visibleAdminNavigation(role);

  return sectionOrder
    .map((section) => ({
      ...section,
      items: visible.filter((item) => item.section === section.id),
    }))
    .filter((section) => section.items.length > 0);
}

export function isActiveAdminRoute(pathname: string, href: string) {
  if (href === "/admin") {
    return pathname === "/admin";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function activeAdminSectionId(pathname: string): AdminNavSectionId | null {
  const item = adminNavigation.find((entry) => isActiveAdminRoute(pathname, entry.href));
  return item ? item.section : null;
}
