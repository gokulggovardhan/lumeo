"use client";

import { usePathname } from "next/navigation";
import {
  isWorkspaceStatusRoute,
  isWorkspaceFitPageRoute,
  isWorkspaceZoomRoute,
  nextWorkspaceZoom,
  workspaceAreaForRoute,
  workspaceAreaLabel,
} from "@/lib/pdf/workspace/presentation";
import {
  adjacentWorkspacePageId,
  workspaceFitModeLabel,
  workspacePagePosition,
  workspaceZoomLabel,
} from "@/lib/pdf/workspace/viewContext";
import {
  useWorkspaceDocument,
  useWorkspaceViewContext,
} from "./WorkspaceDocumentProvider";

/**
 * Workspace status bar (Premium Refinement V1.0, Batches 2 + A):
 * current page selector, zoom/fit, area, revision and draft state.
 * Page Prev/Next update the shared view context and move wired
 * canvases immediately; the page is preserved across area switches.
 * Zoom/fit are real controls only on routes whose canvas consumes
 * them (Edit, Pages, Sign); elsewhere the truthful read-only view
 * chip remains — never a fake control. Client-only; hidden on Finish
 * and outside workspace routes (never Merge/Split/creator/standalone).
 */
export function WorkspaceStatusBar() {
  const pathname = usePathname();
  const { document, draftUnsavedChanges } = useWorkspaceDocument();
  const { viewContext, updateViewContext } = useWorkspaceViewContext();

  if (!document || !isWorkspaceStatusRoute(pathname)) return null;

  const pageIds = document.session.state.document.pages
    .filter((page) => !page.deleted)
    .map((page) => page.id);
  const position = workspacePagePosition(pageIds, viewContext.currentPageId);
  const total = position.total > 0 ? position.total : document.revision.pageCount;
  const area = workspaceAreaForRoute(pathname);
  const previousPageId = adjacentWorkspacePageId(
    pageIds,
    viewContext.currentPageId,
    "previous",
  );
  const nextPageId = adjacentWorkspacePageId(
    pageIds,
    viewContext.currentPageId,
    "next",
  );

  return (
    <div
      data-workspace-status-bar
      className="mx-auto w-full max-w-[1480px] px-4 pt-2 sm:px-6 lg:fixed lg:inset-x-0 lg:bottom-3 lg:z-30 lg:px-8 lg:pt-0"
    >
      <div className="aura-glass-thin flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-xl)] border border-[var(--border-hairline)] px-3 py-1 shadow-[var(--v2-elevation-1)]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous page"
            disabled={!previousPageId}
            onClick={() =>
              previousPageId &&
              updateViewContext({ currentPageId: previousPageId })
            }
            className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span aria-hidden="true">‹</span>
          </button>
          <span
            aria-live="polite"
            data-workspace-status-page
            className="min-w-20 text-center text-xs font-extrabold text-[var(--text-primary)]"
          >
            Page {position.index + 1} / {total}
          </span>
          <button
            type="button"
            aria-label="Next page"
            disabled={!nextPageId}
            onClick={() =>
              nextPageId && updateViewContext({ currentPageId: nextPageId })
            }
            className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>

        {isWorkspaceZoomRoute(pathname) ? (
          <span
            data-workspace-zoom-controls
            className="flex items-center gap-1"
          >
            <button
              type="button"
              aria-label="Zoom out"
              disabled={nextWorkspaceZoom(viewContext.zoom, "out") === null}
              onClick={() => {
                const zoom = nextWorkspaceZoom(viewContext.zoom, "out");
                if (zoom !== null) {
                  updateViewContext({ zoom, fitMode: "custom" });
                }
              }}
              className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span aria-hidden="true">−</span>
            </button>
            <span
              data-workspace-view-chip
              aria-live="polite"
              className="min-w-14 text-center text-xs font-extrabold tabular-nums text-[var(--text-primary)]"
            >
              {/* Zoom only: the pressed Fit width/Fit page button
                  beside it already names the fit mode, so repeating
                  "Fit width" here duplicated the same words. */}
              {workspaceZoomLabel(viewContext.zoom)}
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={nextWorkspaceZoom(viewContext.zoom, "in") === null}
              onClick={() => {
                const zoom = nextWorkspaceZoom(viewContext.zoom, "in");
                if (zoom !== null) {
                  updateViewContext({ zoom, fitMode: "custom" });
                }
              }}
              className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span aria-hidden="true">+</span>
            </button>
            <button
              type="button"
              aria-pressed={viewContext.fitMode === "fit-width"}
              onClick={() =>
                updateViewContext({ zoom: 1, fitMode: "fit-width" })
              }
              className="lumeo-focus-ring inline-flex min-h-11 items-center rounded-[var(--radius-md)] px-2 text-[11px] font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] aria-pressed:text-[var(--text-primary)] aria-pressed:ring-1 aria-pressed:ring-[var(--lumeo-gold)]"
            >
              Fit width
            </button>
            {isWorkspaceFitPageRoute(pathname) ? (
            <button
              type="button"
              aria-pressed={viewContext.fitMode === "fit-page"}
              onClick={() =>
                updateViewContext({ zoom: 1, fitMode: "fit-page" })
              }
              className="lumeo-focus-ring inline-flex min-h-11 items-center rounded-[var(--radius-md)] px-2 text-[11px] font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] aria-pressed:text-[var(--text-primary)] aria-pressed:ring-1 aria-pressed:ring-[var(--lumeo-gold)]"
            >
              Fit page
            </button>
            ) : null}
          </span>
        ) : (
          <span
            data-workspace-view-chip
            className="rounded-[var(--radius-sm)] bg-[var(--surface-raised)] px-2 py-1 text-[11px] font-extrabold text-[var(--text-secondary)]"
          >
            View {workspaceZoomLabel(viewContext.zoom)} ·{" "}
            {workspaceFitModeLabel(viewContext.fitMode)}
          </span>
        )}

        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-[var(--text-secondary)]">
          {area ? <span>{workspaceAreaLabel(area)}</span> : null}
          <span>Revision {document.revision.number}</span>
          {draftUnsavedChanges ? (
            <span data-workspace-status-draft>Unsaved draft</span>
          ) : null}
        </span>
      </div>
    </div>
  );
}
