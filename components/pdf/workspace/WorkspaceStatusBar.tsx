"use client";

import { usePathname } from "next/navigation";
import {
  isWorkspaceStatusRoute,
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
 * Workspace status bar (Premium Refinement V1.0, Batch 2): current page
 * selector, read-only zoom/fit context chips, area, revision and draft
 * state. Page Prev/Next update the shared view context and move the
 * wired Sign canvas immediately; the page is preserved across area
 * switches. Zoom/fit are truthful read-only chips in this batch — no
 * canvas consumes zoom yet, so they are not fake controls. They become
 * controls in the batch that wires Edit/rail zoom consumption.
 * Client-only; hidden on Finish and outside workspace routes (never
 * Merge/Split/creator/standalone).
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
            Page {position.index + 1} of {total}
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

        <span
          data-workspace-view-chip
          className="rounded-[var(--radius-sm)] bg-[var(--surface-raised)] px-2 py-1 text-[11px] font-extrabold text-[var(--text-secondary)]"
        >
          View {workspaceZoomLabel(viewContext.zoom)} ·{" "}
          {workspaceFitModeLabel(viewContext.fitMode)}
        </span>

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
