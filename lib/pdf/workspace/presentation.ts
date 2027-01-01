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

/**
 * Batch A desktop shell boundary. The thumbnails rail and right
 * contextual panel render only on workspace status routes (never Merge,
 * Split, creator/standalone or Finish, which has no page canvas). The
 * rail additionally stays off Edit, whose own page sidebar is the rail
 * there — mounting both would duplicate the same control. Both are
 * desktop-only (mounted at lg and up by WorkspaceShell); mobile keeps
 * the existing bottom navigation until the Batch B sheets.
 */
export const WORKSPACE_PANEL_ROUTES: readonly string[] =
  WORKSPACE_STATUS_ROUTES;

export const WORKSPACE_RAIL_ROUTES: readonly string[] =
  WORKSPACE_STATUS_ROUTES.filter((route) => route !== "/pdf/edit");

export function isWorkspacePanelRoute(pathname: string | null): boolean {
  return pathname !== null && WORKSPACE_PANEL_ROUTES.includes(pathname);
}

export function isWorkspaceRailRoute(pathname: string | null): boolean {
  return pathname !== null && WORKSPACE_RAIL_ROUTES.includes(pathname);
}

/**
 * Routes whose canvas genuinely consumes the shared view-context zoom
 * in Batch A: Edit (stage width + re-raster), Pages/Organize (grid card
 * size) and Sign (stage width inside a scrollable frame). Every other
 * workspace route keeps the truthful read-only view chip — zoom/fit
 * controls are never shown where nothing would move.
 */
export const WORKSPACE_ZOOM_ROUTES: readonly string[] = [
  "/pdf/edit",
  "/pdf/organize",
  "/pdf/sign",
];

export function isWorkspaceZoomRoute(pathname: string | null): boolean {
  return pathname !== null && WORKSPACE_ZOOM_ROUTES.includes(pathname);
}

/** Discrete zoom stops for the status-bar controls (50%–400%). */
export const WORKSPACE_ZOOM_STEPS: readonly number[] = [
  0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4,
];

/**
 * Next zoom stop in a direction, or null at the ends. A continuous
 * zoom (Edit pinch/slider) snaps to the nearest stop beyond it.
 */
export function nextWorkspaceZoom(
  zoom: number,
  direction: "in" | "out",
): number | null {
  const current = Number.isFinite(zoom) ? zoom : 1;
  if (direction === "in") {
    return WORKSPACE_ZOOM_STEPS.find((step) => step > current + 0.001) ?? null;
  }
  const below = WORKSPACE_ZOOM_STEPS.filter(
    (step) => step < current - 0.001,
  );
  return below.length > 0 ? below[below.length - 1] : null;
}

/**
 * Organize grid density from zoom, expressed as a minimum card width
 * for `repeat(auto-fill, minmax(min(100%, Npx), 1fr))` so the column
 * count adapts to the grid's actual container width — never the
 * viewport. (Verifier defect: viewport breakpoints forced 5 columns
 * into the ~340px panel left between the rail and contextual panel
 * at 1280px, squeezing cards to ~52px with labels/icons spilling
 * out.) Zooming in raises the minimum (larger cards, fewer columns),
 * zooming out lowers it; the floor keeps the page label and action
 * icons inside the card at every density, and fit modes use the
 * comfortable default density.
 */
export function organizeGridMinCardPx(input: {
  zoom: number;
  fitMode: "fit-page" | "fit-width" | "custom";
}): number {
  if (input.fitMode !== "custom") return 132;
  const zoom = Number.isFinite(input.zoom) ? input.zoom : 1;
  return Math.round(Math.min(320, Math.max(118, 132 * zoom)));
}

/**
 * Sign stage width as a percentage of its frame. Fit width fills the
 * frame; fit page also respects the frame height cap via the page
 * aspect ratio; custom zoom scales the fit-width size and the frame
 * scrolls. Placed elements are percentage-positioned, so they track
 * the stage at every zoom without coordinate changes.
 */
export function signStageWidthPercent(input: {
  zoom: number;
  fitMode: "fit-page" | "fit-width" | "custom";
  pageAspectRatio: number;
  frameHeightPx?: number;
  frameWidthPx?: number;
}): number {
  if (input.fitMode === "fit-width") return 100;
  if (input.fitMode === "custom") {
    const zoom = Number.isFinite(input.zoom) ? input.zoom : 1;
    return Math.min(400, Math.max(25, zoom * 100));
  }
  const aspect =
    Number.isFinite(input.pageAspectRatio) && input.pageAspectRatio > 0
      ? input.pageAspectRatio
      : 0.75;
  const frameHeight = input.frameHeightPx ?? 512;
  const frameWidth = input.frameWidthPx ?? 0;
  if (!(frameWidth > 0)) return 100;
  const fitWidthPx = Math.min(frameWidth, frameHeight * aspect);
  return Math.min(100, Math.max(10, (fitWidthPx / frameWidth) * 100));
}

/**
 * Fit page is a distinct, consumed mode only on Sign, whose stage has
 * a height-capped frame. Edit and Pages consume fit width + custom
 * zoom; offering Fit page there would be a fake control.
 */
export function isWorkspaceFitPageRoute(pathname: string | null): boolean {
  return pathname === "/pdf/sign";
}
