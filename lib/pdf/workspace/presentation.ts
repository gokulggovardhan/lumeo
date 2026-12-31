import type { WorkspaceArea, WorkspaceOperation } from "./model.ts";

export const WORKSPACE_AREA_PRESENTATION: Record<
  WorkspaceArea,
  { label: string; description: string }
> = {
  edit: { label: "Edit", description: "Text & content" },
  pages: { label: "Pages", description: "Arrange & manage" },
  sign: { label: "Sign", description: "Signatures & initials" },
  enhance: { label: "Add", description: "Watermarks & numbering" },
  optimize: { label: "Compress", description: "Reduce file size" },
  export: { label: "Finish", description: "Review & export" },
};

export function workspaceAreaLabel(area: WorkspaceArea): string {
  return WORKSPACE_AREA_PRESENTATION[area].label;
}

export function workspaceAreaDescription(area: WorkspaceArea): string {
  return WORKSPACE_AREA_PRESENTATION[area].description;
}

export function visibleWorkspaceHistory(
  operations: readonly WorkspaceOperation[],
  cursor: number,
  limit = 4,
): readonly WorkspaceOperation[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0 || cursor <= 0) return [];
  return operations.slice(0, cursor).slice(-safeLimit).reverse();
}

/**
 * Unified header primary navigation (Workspace Premium Refinement V1.0,
 * Batch 2): Edit · Pages · Sign · Add · Finish. Compress deliberately
 * leaves the desktop primary nav; it stays reachable from Finish
 * ("Reduce size first"), document-health suggestions, the mobile More
 * menu, ContinueWithPdf and direct /pdf/compress. Labels stay
 * single-sourced from WORKSPACE_AREA_PRESENTATION above.
 */
export const WORKSPACE_HEADER_NAV_AREAS: readonly WorkspaceArea[] = [
  "edit",
  "pages",
  "sign",
  "enhance",
  "export",
];

export const WORKSPACE_HEADER_NAV: readonly {
  area: WorkspaceArea;
  label: string;
}[] = WORKSPACE_HEADER_NAV_AREAS.map((area) => ({
  area,
  label: WORKSPACE_AREA_PRESENTATION[area].label,
}));

/**
 * Route boundary for the unified header + status bar. Workspace chrome
 * renders only on workspace routes — never on Merge (locked), Split
 * (protected), creator/secondary standalone tools or the /pdf entry,
 * even while a workspace document is in memory. The status bar is
 * hidden on Finish (no page canvas; its sticky download bar owns the
 * bottom there), while the header still shows on Finish.
 */
export const WORKSPACE_HEADER_ROUTES: readonly string[] = [
  "/pdf/edit",
  "/pdf/organize",
  "/pdf/sign",
  "/pdf/add",
  "/pdf/watermark",
  "/pdf/page-numbers",
  "/pdf/header-footer",
  "/pdf/compress",
  "/pdf/finish",
];

export const WORKSPACE_STATUS_ROUTES: readonly string[] =
  WORKSPACE_HEADER_ROUTES.filter((route) => route !== "/pdf/finish");

export function isWorkspaceHeaderRoute(pathname: string | null): boolean {
  return pathname !== null && WORKSPACE_HEADER_ROUTES.includes(pathname);
}

export function isWorkspaceStatusRoute(pathname: string | null): boolean {
  return pathname !== null && WORKSPACE_STATUS_ROUTES.includes(pathname);
}

/** Workspace area a route belongs to, for aria-current and status copy. */
export function workspaceAreaForRoute(
  pathname: string | null,
): WorkspaceArea | null {
  switch (pathname) {
    case "/pdf/edit":
      return "edit";
    case "/pdf/organize":
      return "pages";
    case "/pdf/sign":
      return "sign";
    case "/pdf/add":
    case "/pdf/watermark":
    case "/pdf/page-numbers":
    case "/pdf/header-footer":
      return "enhance";
    case "/pdf/compress":
      return "optimize";
    case "/pdf/finish":
      return "export";
    default:
      return null;
  }
}

/**
 * Header Download gate: hidden on Finish (Finish owns the primary
 * "Download PDF"), disabled while an unsaved draft exists so the header
 * can never silently export stale materialized bytes.
 */
export function workspaceHeaderDownloadState(input: {
  pathname: string | null;
  draftUnsavedChanges: boolean;
}): { hidden: boolean; disabled: boolean; reason: string | null } {
  if (input.pathname === "/pdf/finish") {
    return { hidden: true, disabled: true, reason: null };
  }
  if (input.draftUnsavedChanges) {
    return {
      hidden: false,
      disabled: true,
      reason: "Finish the current edit first",
    };
  }
  return { hidden: false, disabled: false, reason: null };
}
