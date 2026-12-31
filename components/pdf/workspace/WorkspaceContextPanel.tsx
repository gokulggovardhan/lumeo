"use client";

// Right contextual panel (Premium Refinement V1.0, Batch A).
// Presentational only: document identity, health suggestions (folded
// in from the former desktop health strip), recent history and one
// contextual action. It owns no document state, triggers no revision,
// and stores/sends nothing. Desktop only; the mobile sheet variant is
// Batch B.

import { usePathname, useRouter } from "next/navigation";
import { AuraButton } from "@/components/ui/Aura";
import {
  continuationRouteForArea,
  type ContinuationArea,
} from "@/lib/pdf/workspace/continuation";
import { visibleDocumentHealthSuggestions } from "@/lib/pdf/workspace/documentHealth";
import {
  formatWorkspaceFileSize,
  workspacePageLabel,
} from "@/lib/pdf/workspace/documentIdentity";
import type { WorkspaceArea } from "@/lib/pdf/workspace/model";
import {
  visibleWorkspaceHistory,
  workspaceAreaForRoute,
  workspaceAreaLabel,
} from "@/lib/pdf/workspace/presentation";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";

export function WorkspaceContextPanel({
  collapsed,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    document: workspaceDocument,
    documentHealth,
    globalHistory,
    draftUnsavedChanges,
    continueCurrent,
  } = useWorkspaceDocument();

  if (!workspaceDocument) return null;

  const revision = workspaceDocument.revision;
  const area = workspaceAreaForRoute(pathname);
  const recent = visibleWorkspaceHistory(
    workspaceDocument.session.history.operations,
    workspaceDocument.session.state.historyCursor,
    4,
  );
  const derivedRotatedPageCount =
    workspaceDocument.session.state.document.pages.filter(
      (page) => !page.deleted && page.rotation !== 0,
    ).length;
  const suggestions = globalHistory.connected
    ? visibleDocumentHealthSuggestions({
        byteLength: revision.byteLength,
        pageCount: revision.pageCount,
        hasSearchableText: documentHealth.hasSearchableText,
        scannedPageCount: documentHealth.scannedPageCount,
        rotatedPageCount: Math.max(
          documentHealth.rotatedPageCount ?? 0,
          derivedRotatedPageCount,
        ),
        imageHeavy: documentHealth.imageHeavy,
      })
    : [];

  function openArea(target: WorkspaceArea) {
    if (!continueCurrent(target)) return;
    router.push(continuationRouteForArea(target as ContinuationArea));
  }

  if (collapsed) {
    return (
      <aside
        aria-label="Document panel"
        data-workspace-context-panel
        data-collapsed="true"
        className="sticky top-24 flex w-11 shrink-0 flex-col items-center rounded-[var(--radius-xl)] border border-[var(--border-hairline)] bg-[var(--surface-raised)] py-2"
      >
        <button
          type="button"
          aria-label="Show document panel"
          aria-expanded={false}
          onClick={onToggleCollapsed}
          className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-selected)] hover:text-[var(--text-primary)]"
        >
          <span aria-hidden="true">‹</span>
        </button>
        {suggestions.length > 0 ? (
          <span
            aria-label={`${suggestions.length} document suggestions`}
            className="mt-1 rounded-full bg-[var(--surface-selected)] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-[var(--text-primary)]"
          >
            {suggestions.length}
          </span>
        ) : null}
      </aside>
    );
  }

  return (
    <aside
      aria-label="Document panel"
      data-workspace-context-panel
      className="sticky top-24 flex max-h-[calc(100dvh-9rem)] w-72 shrink-0 flex-col overflow-y-auto overscroll-contain rounded-[var(--radius-xl)] border border-[var(--border-hairline)] bg-[var(--surface-raised)] p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          Document
        </p>
        <button
          type="button"
          aria-label="Hide document panel"
          aria-expanded={true}
          onClick={onToggleCollapsed}
          className="lumeo-focus-ring -mr-1 -mt-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-selected)] hover:text-[var(--text-primary)]"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>

      <p
        data-workspace-panel-filename
        title={revision.fileName}
        className="break-words text-sm font-extrabold leading-5 text-[var(--text-primary)]"
      >
        {revision.fileName}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="font-bold text-[var(--text-subtle)]">Pages</dt>
          <dd className="font-extrabold text-[var(--text-primary)]">
            {workspacePageLabel(revision.pageCount)}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-[var(--text-subtle)]">Size</dt>
          <dd className="font-extrabold text-[var(--text-primary)]">
            {formatWorkspaceFileSize(revision.byteLength)}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-[var(--text-subtle)]">Revision</dt>
          <dd className="font-extrabold text-[var(--text-primary)]">
            {revision.number}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-[var(--text-subtle)]">Area</dt>
          <dd className="font-extrabold text-[var(--text-primary)]">
            {area ? workspaceAreaLabel(area) : "Workspace"}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] font-bold text-[var(--text-secondary)]">
        {draftUnsavedChanges
          ? "Unsaved draft in this area"
          : "On this device · saved revision"}
      </p>

      {suggestions.length > 0 ? (
        <section aria-label="Document suggestions" className="mt-4">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            Suggested
          </p>
          <div className="mt-2 grid gap-2">
            {suggestions.map((suggestion) => {
              const active =
                workspaceDocument.session.state.activeArea ===
                suggestion.area;
              return (
                <div
                  key={suggestion.id}
                  className="rounded-[var(--radius-lg)] bg-[rgba(var(--paper-rgb),0.035)] px-3 py-2"
                >
                  <p className="text-xs font-extrabold text-[var(--text-primary)]">
                    {suggestion.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-4 text-[var(--text-muted)]">
                    {suggestion.detail}
                  </p>
                  {active ? (
                    <span className="mt-2 inline-block rounded-full border border-[var(--border-subtle)] px-2 py-1 text-[10px] font-bold text-[var(--text-subtle)]">
                      Available here
                    </span>
                  ) : (
                    <AuraButton
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => openArea(suggestion.area)}
                      className="mt-2 text-xs"
                    >
                      {suggestion.id === "ocr"
                        ? "Recognize text"
                        : suggestion.area === "pages"
                          ? "Fix rotation"
                          : "Reduce size"}
                    </AuraButton>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section aria-label="Recent changes" className="mt-4">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            Recent changes
          </p>
          <ol className="mt-2 grid gap-1">
            {recent.map((operation) => (
              <li
                key={`${operation.area}:${operation.id}`}
                className="rounded-[var(--radius-md)] bg-[rgba(var(--paper-rgb),0.035)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
              >
                {operation.description}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <div className="mt-4 border-t border-[var(--border-hairline)] pt-3">
        <AuraButton
          type="button"
          variant="secondary"
          size="md"
          onClick={() => openArea("export")}
          className="w-full text-xs"
        >
          Review &amp; finish
        </AuraButton>
      </div>
    </aside>
  );
}
