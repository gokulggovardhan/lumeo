// Workspace view-context foundation (Premium Refinement V1.0, Phase 04
// addendum): pure, dependency-free model for preserving selected page,
// zoom, fit mode and scroll across compatible area switches. No document
// bytes, no storage, no network — in-memory only, like the session layer.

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

export function clampWorkspaceZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(WORKSPACE_ZOOM_MAX, Math.max(WORKSPACE_ZOOM_MIN, zoom));
}

export function updateWorkspaceViewContext(
  context: WorkspaceViewContext,
  patch: Partial<WorkspaceViewContext>,
): WorkspaceViewContext {
  return {
    currentPageId: patch.currentPageId ?? context.currentPageId,
    selectedPageIds: patch.selectedPageIds ?? context.selectedPageIds,
    zoom: clampWorkspaceZoom(patch.zoom ?? context.zoom),
    fitMode: patch.fitMode ?? context.fitMode,
    scrollTop: Math.max(0, patch.scrollTop ?? context.scrollTop),
  };
}

/**
 * Reconcile view context after a topology change (reorder/delete/insert).
 * Surviving page IDs keep context; a deleted current page falls to the
 * nearest surviving neighbour by previous order, never to an unrelated
 * page. Selection keeps only surviving IDs.
 */
export function reconcileWorkspaceViewContext(
  context: WorkspaceViewContext,
  previousPageIds: readonly string[],
  nextPageIds: readonly string[],
): WorkspaceViewContext {
  const next = new Set(nextPageIds);
  const selectedPageIds = context.selectedPageIds.filter((id) => next.has(id));
  let currentPageId =
    context.currentPageId && next.has(context.currentPageId)
      ? context.currentPageId
      : null;
  if (!currentPageId && context.currentPageId) {
    const at = previousPageIds.indexOf(context.currentPageId);
    for (let step = 1; step < previousPageIds.length && !currentPageId; step++) {
      const after = previousPageIds[at + step];
      const before = previousPageIds[at - step];
      if (after && next.has(after)) currentPageId = after;
      else if (before && next.has(before)) currentPageId = before;
    }
  }
  if (!currentPageId) currentPageId = nextPageIds[0] ?? null;
  return { ...context, currentPageId, selectedPageIds };
}
