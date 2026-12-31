"use client";

import { useId } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AuraButton } from "@/components/ui/Aura";
import {
  continuationRouteForArea,
  type ContinuationArea,
} from "@/lib/pdf/workspace/continuation";
import {
  formatWorkspaceFileSize,
  workspaceDocumentDescription,
  workspacePageLabel,
} from "@/lib/pdf/workspace/documentIdentity";
import type { WorkspaceArea } from "@/lib/pdf/workspace/model";
import {
  isWorkspaceHeaderRoute,
  visibleWorkspaceHistory,
  workspaceAreaForRoute,
  workspaceHeaderDownloadState,
  WORKSPACE_HEADER_NAV,
} from "@/lib/pdf/workspace/presentation";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";
import { useWorkspaceDownload } from "./useWorkspaceDownload";

function routeForArea(area: WorkspaceArea): string {
  return continuationRouteForArea(area as ContinuationArea);
}

/**
 * Unified workspace header (Premium Refinement V1.0, Batch 2): one glass
 * bar carrying document identity, Undo/Redo, desktop area navigation
 * (Edit · Pages · Sign · Add · Finish), Recent changes and Download.
 * Replaces the former identity + history bars. Client-only, renders
 * nothing without a workspace document or outside workspace routes
 * (never Merge/Split/creator/standalone), and never adds a heading —
 * the page SEO H1 stays the only H1.
 */
export function WorkspaceHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const descriptionId = useId();
  const downloadReasonId = useId();
  const {
    document,
    draftHistory,
    globalHistory,
    draftUnsavedChanges,
    undoWorkspace,
    redoWorkspace,
    continueCurrent,
    requestWorkspaceAction,
  } = useWorkspaceDocument();
  const { download, error: downloadError, busy: downloadBusy } =
    useWorkspaceDownload();

  if (!document || !isWorkspaceHeaderRoute(pathname)) return null;

  const revision = document.revision;
  const fullDescription = workspaceDocumentDescription(revision);
  const currentArea = workspaceAreaForRoute(pathname);
  const activeArea = document.session.state.activeArea;
  const downloadState = workspaceHeaderDownloadState({
    pathname,
    draftUnsavedChanges,
  });
  const recent = visibleWorkspaceHistory(
    document.session.history.operations,
    document.session.state.historyCursor,
    4,
  );

  function moveHistory(direction: "undo" | "redo") {
    // Draft history first: an unsaved page/sign/watermark change is the
    // newest action, so the one visible Undo/Redo must revert that
    // before stepping between saved workspace revisions.
    if (direction === "undo" && draftHistory?.canUndo) {
      draftHistory.undo();
      return;
    }
    if (direction === "redo" && draftHistory?.canRedo) {
      draftHistory.redo();
      return;
    }
    // Global revision step under a dirty draft would change the
    // revision beneath it: guard first (registered draft history above
    // already stepped the draft itself, so it never reaches here).
    requestWorkspaceAction({ kind: "history", direction }, () => {
      const restored =
        direction === "undo" ? undoWorkspace() : redoWorkspace();
      if (!restored) return;
      router.push(routeForArea(restored.session.state.activeArea));
    });
  }

  function moveTo(area: WorkspaceArea) {
    const route = routeForArea(area);
    if (pathname === route) return;
    requestWorkspaceAction(
      {
        kind: "navigate",
        fromArea: currentArea ?? activeArea,
        toArea: area,
      },
      () => {
        if (!continueCurrent(area)) return;
        router.push(route);
      },
    );
  }

  return (
    <section
      aria-label="Current Workspace document"
      aria-describedby={descriptionId}
      data-workspace-header
      data-workspace-document-identity
      data-workspace-revision-number={revision.number}
      className="mx-auto w-full max-w-[1480px] px-4 pt-2 sm:px-6 lg:px-8"
    >
      <p id={descriptionId} className="sr-only">
        {fullDescription}
      </p>
      <div className="aura-glass-thin relative flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 rounded-[var(--radius-xl)] border border-[var(--border-hairline)] px-3 py-2 shadow-[var(--v2-elevation-1)]">
        <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-none sm:basis-56">
          <span
            aria-hidden="true"
            className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--surface-raised)] px-2 py-1 text-[10px] font-black text-[var(--text-secondary)]"
          >
            PDF
          </span>
          <span
            data-workspace-document-filename
            title={revision.fileName}
            className="block min-w-0 flex-1 truncate text-sm font-extrabold text-[var(--text-primary)]"
          >
            {revision.fileName}
          </span>
        </div>

        <dl className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-[var(--text-secondary)]">
          <div>
            <dt className="sr-only">Pages</dt>
            <dd data-workspace-document-pages>
              {workspacePageLabel(revision.pageCount)}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Revision</dt>
            <dd data-workspace-document-revision>
              Revision {revision.number}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Current file size</dt>
            <dd data-workspace-document-size>
              {formatWorkspaceFileSize(revision.byteLength)}
            </dd>
          </div>
        </dl>

        <div className="flex items-center gap-1">
          <AuraButton
            type="button"
            variant="secondary"
            size="md"
            aria-label="Revert workspace revision"
            onClick={() => moveHistory("undo")}
            disabled={!draftHistory?.canUndo && (!globalHistory.connected || !globalHistory.canUndo)}
          >
            Undo
          </AuraButton>
          <AuraButton
            type="button"
            variant="secondary"
            size="md"
            aria-label="Restore workspace revision"
            onClick={() => moveHistory("redo")}
            disabled={!draftHistory?.canRedo && (!globalHistory.connected || !globalHistory.canRedo)}
          >
            Redo
          </AuraButton>
        </div>

        <nav
          aria-label="Workspace tools"
          className="hidden items-center gap-1 border-l border-[var(--border-hairline)] pl-2 lg:flex"
        >
          {WORKSPACE_HEADER_NAV.map((tool) => (
            <button
              key={tool.area}
              type="button"
              onClick={() => moveTo(tool.area)}
              aria-current={currentArea === tool.area ? "page" : undefined}
              className="lumeo-focus-ring inline-flex min-h-11 items-center rounded-[var(--radius-md)] px-2.5 text-xs font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] aria-[current=page]:bg-[var(--surface-selected)] aria-[current=page]:text-[var(--text-primary)]"
            >
              {tool.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          {recent.length > 0 ? (
            <details className="min-w-0 text-xs text-[var(--text-secondary)]">
              <summary className="lumeo-focus-ring inline-flex min-h-11 cursor-pointer items-center rounded-[var(--radius-sm)] px-2 font-bold">
                Recent changes
              </summary>
              <ol className="absolute right-3 z-30 mt-2 grid min-w-56 gap-1 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--surface-overlay)] p-2 shadow-[var(--v2-elevation-3)]">
                {recent.map((operation) => (
                  <li
                    key={`${operation.area}:${operation.id}`}
                    className="rounded-[var(--radius-md)] px-2 py-1.5 text-[var(--text-secondary)]"
                  >
                    {operation.description}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}

          <details className="min-w-0 text-xs text-[var(--text-secondary)]">
            <summary className="lumeo-focus-ring inline-flex min-h-11 cursor-pointer items-center rounded-[var(--radius-sm)] px-2 font-extrabold">
              Full details
            </summary>
            <p
              data-workspace-document-full-description
              className="absolute right-3 z-30 mt-2 max-w-md break-words rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--surface-overlay)] p-3 leading-5 shadow-[var(--v2-elevation-3)]"
            >
              {fullDescription}
            </p>
          </details>

          {!downloadState.hidden ? (
            <span className="flex items-center gap-2">
              {downloadState.reason ? (
                <span
                  id={downloadReasonId}
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {downloadState.reason}
                </span>
              ) : null}
              <AuraButton
                type="button"
                variant="success"
                size="md"
                aria-label="Download current PDF revision"
                aria-describedby={
                  downloadState.reason ? downloadReasonId : undefined
                }
                disabled={downloadState.disabled || downloadBusy}
                aria-busy={downloadBusy || undefined}
                loading={downloadBusy}
                onClick={() => void download()}
              >
                {downloadBusy ? "Verifying…" : "Download"}
              </AuraButton>
            </span>
          ) : null}
        </div>

        {downloadError ? (
          <p
            role="alert"
            className="w-full text-xs font-semibold text-[var(--text-danger)]"
          >
            {downloadError}
          </p>
        ) : null}
      </div>
    </section>
  );
}
