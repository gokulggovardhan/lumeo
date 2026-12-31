"use client";

// Desktop thumbnails rail (Premium Refinement V1.0, Batch A).
// Visible pages only, keyed by stable workspace page id. Clicking or
// arrowing sets the shared view-context current page; wired canvases
// (Sign, Pages) follow immediately and other areas preserve the page
// on switch. The rail never mutates the document, revision or history.
// Thumbnails render in-browser from the current revision bytes through
// the shared Edit thumbnail core — nothing is uploaded or stored.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { copyArrayBuffer } from "@/lib/pdf/arrayBuffer";
import { openPdfJsDocument } from "@/lib/pdf/pdfjs";
import {
  THUMBNAIL_ROW_HEIGHT_PX,
  workspaceRailPages,
} from "@/lib/pdf/workspace/thumbnails";
import {
  useWorkspaceDocument,
  useWorkspaceViewContext,
} from "./WorkspaceDocumentProvider";
import { usePageThumbnails } from "./usePageThumbnails";

export function WorkspaceThumbnailRail({
  collapsed,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const { document: workspaceDocument } = useWorkspaceDocument();
  const { viewContext, updateViewContext } = useWorkspaceViewContext();
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const [docReady, setDocReady] = useState(0);
  const revisionBytes = workspaceDocument?.revision.bytes ?? null;

  // One pdfjs document per materialized revision, opened from a copy so
  // pdfjs can never detach the workspace revision bytes. Destroyed on
  // revision change/unmount; a superseded open is destroyed on arrival.
  useEffect(() => {
    if (!revisionBytes) return;
    let cancelled = false;
    void (async () => {
      try {
        const doc = await openPdfJsDocument(
          new Uint8Array(copyArrayBuffer(revisionBytes)),
        );
        if (cancelled) {
          void (doc as PDFDocumentProxy & {
            destroy?: () => Promise<void> | void;
          }).destroy?.();
          return;
        }
        const previous = pdfDocRef.current;
        pdfDocRef.current = doc;
        if (previous && previous !== doc) {
          void (previous as PDFDocumentProxy & {
            destroy?: () => Promise<void> | void;
          }).destroy?.();
        }
        setDocReady((current) => current + 1);
      } catch {
        // Best-effort: page buttons stay usable without thumbnails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [revisionBytes]);

  useEffect(
    () => () => {
      const doc = pdfDocRef.current;
      pdfDocRef.current = null;
      void (doc as (PDFDocumentProxy & {
        destroy?: () => Promise<void> | void;
      }) | null)?.destroy?.();
    },
    [],
  );

  const getDocument = useCallback(() => pdfDocRef.current, []);

  const railPages = useMemo(
    () =>
      workspaceDocument
        ? workspaceRailPages(workspaceDocument.session.state.document.pages)
        : [],
    [workspaceDocument],
  );
  const currentIndex = Math.max(
    0,
    railPages.findIndex((page) => page.id === viewContext.currentPageId),
  );
  // Thumbnails come from the materialized revision. A draft topology
  // change (unsaved duplicate/delete) can briefly make the visible
  // model longer than the revision; those pages keep their button and
  // simply have no thumbnail until the revision is saved.

  const { visibleThumbnails, thumbnailWindow, listRef, onListScroll } =
    usePageThumbnails({
      pageCount: collapsed ? 0 : railPages.length,
      activePageIndex: currentIndex,
      docReady,
      getDocument,
    });

  if (!workspaceDocument) return null;

  function openPage(pageId: string) {
    updateViewContext({
      currentPageId: pageId,
      selectedPageIds: [pageId],
    });
  }

  function onRailKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = railPages[currentIndex + delta];
    if (!next) return;
    openPage(next.id);
    const list = listRef.current;
    const target = list?.querySelector<HTMLElement>(
      `[data-workspace-rail-page="${next.index}"]`,
    );
    target?.focus();
  }

  if (collapsed) {
    return (
      <aside
        aria-label="Pages"
        data-workspace-thumbnail-rail
        data-collapsed="true"
        className="sticky top-24 flex w-11 shrink-0 flex-col items-center rounded-[var(--radius-xl)] border border-[var(--border-hairline)] bg-[var(--surface-raised)] py-2"
      >
        <button
          type="button"
          aria-label="Show page thumbnails"
          aria-expanded={false}
          onClick={onToggleCollapsed}
          className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-selected)] hover:text-[var(--text-primary)]"
        >
          <span aria-hidden="true">›</span>
        </button>
        <span className="mt-1 text-[10px] font-extrabold tabular-nums text-[var(--text-secondary)]">
          {currentIndex + 1}/{railPages.length}
        </span>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Pages"
      data-workspace-thumbnail-rail
      className="sticky top-24 flex max-h-[calc(100dvh-9rem)] w-40 shrink-0 flex-col rounded-[var(--radius-xl)] border border-[var(--border-hairline)] bg-[var(--surface-raised)]"
    >
      <div className="flex items-center justify-between px-3 pt-2">
        <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          Pages
        </p>
        <button
          type="button"
          aria-label="Hide page thumbnails"
          aria-expanded={true}
          onClick={onToggleCollapsed}
          className="lumeo-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-sm font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-selected)] hover:text-[var(--text-primary)]"
        >
          <span aria-hidden="true">‹</span>
        </button>
      </div>
      <ul
        ref={listRef}
        aria-label="Document pages"
        data-thumbnail-virtualized={
          thumbnailWindow.virtualized ? "true" : "false"
        }
        data-thumbnail-window-size={thumbnailWindow.indices.length}
        onScroll={onListScroll}
        onKeyDown={onRailKeyDown}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 ${
          thumbnailWindow.virtualized ? "" : "space-y-2"
        }`}
      >
        {thumbnailWindow.topSpacerPx > 0 ? (
          <li
            aria-hidden="true"
            style={{ height: thumbnailWindow.topSpacerPx }}
          />
        ) : null}
        {thumbnailWindow.indices.map((index) => {
          const page = railPages[index];
          if (!page) return null;
          const current = page.id === viewContext.currentPageId;
          const url = visibleThumbnails[index];
          return (
            <li
              key={page.id}
              className={thumbnailWindow.virtualized ? "overflow-hidden" : ""}
              style={
                thumbnailWindow.virtualized
                  ? { height: THUMBNAIL_ROW_HEIGHT_PX }
                  : undefined
              }
            >
              <button
                type="button"
                aria-current={current ? "page" : undefined}
                aria-label={`Go to page ${index + 1}`}
                data-workspace-rail-page={index}
                tabIndex={current ? 0 : -1}
                onClick={() => openPage(page.id)}
                className={`lumeo-focus-ring block min-h-11 w-full overflow-hidden rounded-[var(--radius-md)] border bg-[var(--atelier-surface-1)] transition ${
                  current
                    ? "border-[var(--lumeo-gold)] ring-2 ring-[var(--lumeo-gold)]/40"
                    : "border-[var(--text-primary)]/12 hover:border-[var(--text-primary)]/30"
                }`}
              >
                <span className="relative block aspect-[1/1.35] w-full bg-white">
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- blob: URL from a canvas render; next/image cannot optimise it.
                    <img
                      src={url}
                      alt=""
                      className="h-full w-full object-contain"
                      draggable={false}
                      style={
                        page.rotation
                          ? { transform: `rotate(${page.rotation}deg)` }
                          : undefined
                      }
                    />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-[10px] text-[#8b8f98]">
                      …
                    </span>
                  )}
                  {page.rotation ? (
                    <span className="absolute right-1 top-1 rounded-full bg-[var(--surface-overlay)] px-1.5 py-0.5 text-[9px] font-extrabold text-[var(--text-secondary)]">
                      {page.rotation}°
                    </span>
                  ) : null}
                </span>
                <span className="block px-1 py-1 text-center text-[10px] font-semibold tabular-nums text-[var(--text-secondary)]">
                  {index + 1}
                </span>
              </button>
            </li>
          );
        })}
        {thumbnailWindow.bottomSpacerPx > 0 ? (
          <li
            aria-hidden="true"
            style={{ height: thumbnailWindow.bottomSpacerPx }}
          />
        ) : null}
      </ul>
    </aside>
  );
}
