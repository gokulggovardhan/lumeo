import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

// Admin D guard: exactly six top-level sections, every existing Admin
// route preserved under one of them, owner pages role-gated, and the
// shell surfaces white (no dark sidebar/mobile panel returning).
test("Admin navigation has six sections and preserves all 11 routes", () => {
  const navigation = read("lib/admin/navigation.ts");

  for (const label of ["Overview", "Inbox", "Tools", "Content", "Insights", "System"]) {
    assert.ok(navigation.includes(`label: "${label}"`), `section missing: ${label}`);
  }
  const hrefs = [...navigation.matchAll(/href: "(\/admin[^"]*)"/g)].map((m) => m[1]);
  for (const href of [
    "/admin", "/admin/inbox", "/admin/tools", "/admin/announcements",
    "/admin/seo", "/admin/analytics", "/admin/health", "/admin/errors",
    "/admin/audit", "/admin/members", "/admin/settings",
  ]) {
    assert.ok(hrefs.includes(href), `route lost in nav regroup: ${href}`);
  }
  assert.match(navigation, /label: "Administrators"[\s\S]*?roles: \["owner"\]/);
  assert.match(navigation, /label: "Settings"[\s\S]*?roles: \["owner"\]/);
  assert.ok(!navigation.includes("groupedAdminNavigation"), "old 5-group nav returned");
});

test("Admin shell is white and expands only the active section", () => {
  const sidebar = read("components/admin/ControlCenterSidebar.tsx");
  const mobile = read("components/admin/ControlCenterMobileNav.tsx");
  const globals = read("app/globals.css");

  for (const source of [sidebar, mobile]) {
    assert.ok(source.includes("sectionedAdminNavigation"), "shell must use six-section nav");
    assert.ok(source.includes("activeAdminSectionId"), "shell must expand the active section");
    assert.ok(!source.includes("rgba(17,19,16"), "dark shell surface returned");
    assert.ok(!source.includes("rgba(23,25,22"), "dark mobile panel returned");
  }
  assert.ok(sidebar.includes("bg-white"), "sidebar must be white");
  assert.ok(mobile.includes("bg-white"), "mobile panel must be white");
  const adminBlock = globals.match(/\.admin-control-center\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(adminBlock.includes("--surface-base: #ffffff"), "admin cards must be white");
  assert.ok(adminBlock.includes("--text-primary: #1c1f1a"), "admin ink text missing");
});
