"use client";

import { usePathname } from "next/navigation";
import { BrandLockup } from "@/components/BrandMark";
import { AdminIcon } from "@/components/admin/AdminIcons";
import { AdminSignOutButton } from "@/components/admin/AdminSignOutButton";
import { InboxCountBadge } from "@/components/admin/InboxCountBadge";
import {
  activeAdminSectionId,
  isActiveAdminRoute,
  sectionedAdminNavigation,
} from "@/lib/admin/navigation";
import type { AdminRole } from "@/lib/admin/types";

// Admin D shell: six sections only (Overview, Inbox, Tools, Content,
// Insights, System) on a clean white premium surface. The active section
// expands its existing pages underneath; no route or function is removed.
export function ControlCenterSidebar({
  email,
  role,
}: {
  email: string | null;
  role: AdminRole;
}) {
  const pathname = usePathname();
  const sections = sectionedAdminNavigation(role);
  const activeSection = activeAdminSectionId(pathname);

  return (
    <aside className="sticky top-0 hidden h-dvh w-[16.5rem] shrink-0 border-r border-[var(--border-hairline)] bg-white px-4 py-5 lg:flex lg:flex-col">
      <a
        href="/admin"
        className="rounded-xl px-2 py-1.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--lumeo-gold-rgb),0.22)]"
        aria-label="Lumeo Admin Overview"
      >
        <BrandLockup tone="dark" markSize="h-9 w-9" />
      </a>

      <div className="mt-7 flex-1 overflow-y-auto pr-1">
        <p className="px-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--text-subtle)]">
          Admin Console
        </p>

        <nav className="mt-4 space-y-1" aria-label="Admin navigation">
          {sections.map((section) => {
            const sectionActive = section.id === activeSection;
            const showItems = sectionActive && section.items.length > 1;
            return (
              <div key={section.id}>
                <a
                  href={section.href}
                  aria-current={sectionActive && !showItems ? "page" : undefined}
                  className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--lumeo-gold-rgb),0.2)] ${
                    sectionActive
                      ? "bg-[rgba(var(--lumeo-seal-rgb),0.1)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[rgba(var(--lumeo-paper-rgb),0.05)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {sectionActive ? (
                    <span
                      className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-[var(--lumeo-gold-500)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <AdminIcon
                    name={section.icon}
                    className={`h-4 w-4 shrink-0 ${sectionActive ? "text-[var(--text-accent)]" : "text-[var(--text-subtle)] group-hover:text-[var(--text-secondary)]"}`}
                  />
                  <span className="min-w-0 flex-1 truncate">{section.label}</span>
                  {section.id === "inbox" ? <InboxCountBadge /> : null}
                </a>
                {showItems ? (
                  <div className="mt-1 space-y-0.5 pl-10">
                    {section.items.map((item) => {
                      const active = isActiveAdminRoute(pathname, item.href);
                      return (
                        <a
                          key={item.href}
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={`flex min-h-11 items-center rounded-lg px-2.5 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--lumeo-gold-rgb),0.2)] ${
                            active
                              ? "text-[var(--text-primary)] underline decoration-[var(--lumeo-gold-500)] decoration-2 underline-offset-4"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {item.label}
                        </a>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
        <div className="rounded-xl bg-[rgba(var(--lumeo-paper-rgb),0.04)] p-3">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {email || "Administrator"}
          </p>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-accent)]">
              {role}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-subtle)]">
              secure
            </span>
          </div>
          <div className="mt-3">
            <AdminSignOutButton />
          </div>
        </div>
      </div>
    </aside>
  );
}
