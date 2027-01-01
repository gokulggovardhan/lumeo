// Workspace view-context foundation (Premium Refinement V1.0, Phase 04
// addendum): pure, dependency-free model for preserving selected page,
// zoom, fit mode and scroll across compatible area switches. No document
// bytes, no storage, no network — in-memory only, like the session layer.
//
// Invariants (verifier conditions from the foundation review, enforced
// here before any UI wiring consumes the model):
// - scrollTop is always a finite number >= 0 (NaN/Infinity never stick).
// - currentPageId is either null or a page the caller knows; reconcile
//   never invents a neighbour for an unknown current page.
// - selectedPageIds has no duplicates and always contains the current
//   page when one is set, so selection and current page cannot disagree.

export type WorkspaceFitMode = "fit-page" | "fit-width" | "custom";

export interface WorkspaceViewContext {
  currentPageId: string | null;
  selectedPageIds: readonly string[];
  zoom: number;
  fitMode: WorkspaceFitMode;
  scrollTop: number;
}

export const WORKSPACE_ZOOM_MIN = 0.25;
export const WORKSPACE_ZOOM_MAX = 4;

const FIT_MODES: readonly WorkspaceFitMode[] = [
  "fit-page",
  "fit-width",
  "custom",
];

export function clampWorkspaceZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(WORKSPACE_ZOOM_MAX, Math.max(WORKSPACE_ZOOM_MIN, zoom));
}

export function sanitizeWorkspaceScrollTop(
  scrollTop: number,
  fallback = 0,
): number {
  if (Number.isFinite(scrollTop)) return Math.max(0, scrollTop);
  return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
}

function sanitizeFitMode(fitMode: WorkspaceFitMode): WorkspaceFitMode {
  return FIT_MODES.includes(fitMode) ? fitMode : "fit-width";
}

/**
 * Selection consistency: de-duplicate (first occurrence wins, order kept)
 * and guarantee the current page is selected when one is set. An empty
 * selection is only consistent when there is no current page.
 */
export function consistentWorkspaceSelection(
  currentPageId: string | null,
  selectedPageIds: readonly string[],
): readonly string[] {
  const seen = new Set<string>();
  const selection: string[] = [];
  for (const id of selectedPageIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    selection.push(id);
  }
  if (currentPageId && !seen.has(currentPageId)) {
    selection.unshift(currentPageId);
  }
  return selection;
}

export function createWorkspaceViewContext(
  firstPageId: string | null = null,
): WorkspaceViewContext {
  return {
    currentPageId: firstPageId,
    selectedPageIds: firstPageId ? [firstPageId] : [],
    zoom: 1,
    fitMode: "fit-width",
    scrollTop: 0,
  };
}

export function updateWorkspaceViewContext(
  context: WorkspaceViewContext,
  patch: Partial<WorkspaceViewContext>,
): WorkspaceViewContext {
  // `"key" in patch` (not `??`) so a caller can explicitly clear the
  // current page to null instead of the old value silently sticking.
  const currentPageId =
    "currentPageId" in patch
      ? (patch.currentPageId ?? null)
      : context.currentPageId;
  const selectedPageIds =
    "selectedPageIds" in patch && patch.selectedPageIds
      ? patch.selectedPageIds
      : context.selectedPageIds;
  return {
    currentPageId,
    selectedPageIds: consistentWorkspaceSelection(
      currentPageId,
      selectedPageIds,
    ),
    zoom: clampWorkspaceZoom(
      "zoom" in patch && patch.zoom !== undefined ? patch.zoom : context.zoom,
    ),
    fitMode: sanitizeFitMode(
      "fitMode" in patch && patch.fitMode ? patch.fitMode : context.fitMode,
    ),
    scrollTop: sanitizeWorkspaceScrollTop(
      "scrollTop" in patch && patch.scrollTop !== undefined
        ? patch.scrollTop
        : context.scrollTop,
      context.scrollTop,
    ),
  };
}

/**
 * Reconcile view context after a topology change (reorder/delete/insert).
 * Surviving page IDs keep context; a deleted current page falls to the
 * nearest surviving neighbour by previous order, never to an unrelated
 * page. An unknown current page (in neither list) falls back
 * deterministically to the first surviving selected page, else the first
 * next page — it has no neighbours to be near. Selection keeps only
 * surviving IDs and stays consistent with the reconciled current page.
 */
export function reconcileWorkspaceViewContext(
  context: WorkspaceViewContext,
  previousPageIds: readonly string[],
  nextPageIds: readonly string[],
): WorkspaceViewContext {
  const next = new Set(nextPageIds);
  const survivingSelection = context.selectedPageIds.filter((id) =>
    next.has(id),
  );
  let currentPageId =
    context.currentPageId && next.has(context.currentPageId)
      ? context.currentPageId
      : null;
  if (!currentPageId && context.currentPageId) {
    const at = previousPageIds.indexOf(context.currentPageId);
    if (at >= 0) {
      for (
        let step = 1;
        step < previousPageIds.length && !currentPageId;
        step++
      ) {
        const after = previousPageIds[at + step];
        const before = previousPageIds[at - step];
        if (after && next.has(after)) currentPageId = after;
        else if (before && next.has(before)) currentPageId = before;
      }
    }
  }
  if (!currentPageId) {
    currentPageId = survivingSelection[0] ?? nextPageIds[0] ?? null;
  }
  return {
    currentPageId,
    selectedPageIds: consistentWorkspaceSelection(
      currentPageId,
      survivingSelection,
    ),
    zoom: clampWorkspaceZoom(context.zoom),
    fitMode: sanitizeFitMode(context.fitMode),
    scrollTop: sanitizeWorkspaceScrollTop(context.scrollTop),
  };
}

/**
 * Position of the current page within the visible page list for the
 * status bar. An unknown/absent current page reports the first page
 * (index 0) rather than a position outside the document; an empty list
 * reports index -1 and total 0.
 */
export function workspacePagePosition(
  pageIds: readonly string[],
  currentPageId: string | null,
): { index: number; total: number; currentPageId: string | null } {
  if (pageIds.length === 0) {
    return { index: -1, total: 0, currentPageId: null };
  }
  const found = currentPageId ? pageIds.indexOf(currentPageId) : -1;
  const index = found >= 0 ? found : 0;
  return { index, total: pageIds.length, currentPageId: pageIds[index] };
}

/** Adjacent page id for status-bar Prev/Next; null at the ends. */
export function adjacentWorkspacePageId(
  pageIds: readonly string[],
  currentPageId: string | null,
  direction: "previous" | "next",
): string | null {
  const { index } = workspacePagePosition(pageIds, currentPageId);
  if (index < 0) return null;
  const target = direction === "next" ? index + 1 : index - 1;
  return pageIds[target] ?? null;
}

export function workspaceZoomLabel(zoom: number): string {
  return `${Math.round(clampWorkspaceZoom(zoom) * 100)}%`;
}

export function workspaceFitModeLabel(fitMode: WorkspaceFitMode): string {
  switch (sanitizeFitMode(fitMode)) {
    case "fit-page":
      return "Fit page";
    case "custom":
      return "Custom zoom";
    default:
      return "Fit width";
  }
}
