"use client";

// Shared page-thumbnail render core (Premium Refinement V1.0, Batch A).
// Extracted verbatim from the Edit page sidebar so the workspace
// thumbnails rail and the Edit sidebar share one render lifecycle:
// generation-tagged renders (stale sets discarded by comparison), blob
// URLs revoked, canvases zeroed, render tasks cancelled on document
// change/unmount, and a bounded worker pool. Virtualization window
// math is single-sourced in lib/pdf/edit/thumbnailVirtualization.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { renderPageWithTimeout } from "@/lib/pdf/pdfjs";
import {
  THUMBNAIL_ROW_HEIGHT_PX,
  computeThumbnailWindow,
  scrollTopForThumbnail,
} from "@/lib/pdf/workspace/thumbnails";

const THUMBNAIL_SCALE = 0.28;
const THUMBNAIL_CONCURRENCY = 3;

export type PageThumbnailPerformanceSample = {
  durationMs: number;
  pageCount: number;
  renderedCount: number;
  failedCount: number;
  mountedRowCount: number;
  virtualized: boolean;
};

export function usePageThumbnails({
  pageCount,
  activePageIndex,
  docReady,
  getDocument,
  onPerformanceSample,
}: {
  pageCount: number;
  activePageIndex: number;
  /** Bumped by the owner whenever the underlying pdfjs document is replaced. */
  docReady: number;
  getDocument: () => PDFDocumentProxy | null;
  onPerformanceSample?: (sample: PageThumbnailPerformanceSample) => void;
}) {
  // Thumbnails carry the document generation they were rendered from, so a
  // stale set is discarded by COMPARISON at render time rather than by
  // clearing state in the effect body. Same visible result, no
  // setState-in-effect and no cascading render -- and the previous set stays
  // on screen until the first new thumbnail actually arrives.
  const [thumbnails, setThumbnails] = useState<{
    generation: number;
    urls: Record<number, string>;
  }>({
    generation: -1,
    urls: {},
  });
  const visibleThumbnails =
    thumbnails.generation === docReady ? thumbnails.urls : {};
  const urlsRef = useRef<Map<number, string>>(new Map());
  const thumbnailGenerationRef = useRef(-1);
  const listRef = useRef<HTMLUListElement | null>(null);
  const scrollMetricsFrameRef = useRef<number | null>(null);
  const [scrollMetrics, setScrollMetrics] = useState({
    top: 0,
    height: THUMBNAIL_ROW_HEIGHT_PX * 8,
  });
  const thumbnailWindow = useMemo(
    () =>
      computeThumbnailWindow({
        pageCount,
        scrollTop: scrollMetrics.top,
        viewportHeight: scrollMetrics.height,
      }),
    [pageCount, scrollMetrics.height, scrollMetrics.top],
  );

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      setScrollMetrics((current) => {
        const next = {
          top: list.scrollTop,
          height: Math.max(1, list.clientHeight),
        };
        return current.top === next.top && current.height === next.height
          ? current
          : next;
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!thumbnailWindow.virtualized) return;
    const list = listRef.current;
    if (!list) return;
    const targetTop = activePageIndex * THUMBNAIL_ROW_HEIGHT_PX;
    const targetBottom = targetTop + THUMBNAIL_ROW_HEIGHT_PX;
    const visibleTop = list.scrollTop;
    const visibleBottom = visibleTop + list.clientHeight;
    if (targetTop >= visibleTop && targetBottom <= visibleBottom) return;
    const nextTop = scrollTopForThumbnail({
      pageIndex: activePageIndex,
      viewportHeight: list.clientHeight,
    });
    list.scrollTop = nextTop;
    setScrollMetrics({
      top: nextTop,
      height: Math.max(1, list.clientHeight),
    });
  }, [activePageIndex, thumbnailWindow.virtualized]);

  // Keyed on docReady as well as pageCount: a reorder or a text edit
  // replaces the document without necessarily changing how many pages it
  // has, and every thumbnail is stale the moment it does. For large
  // documents only the current virtual window is retained; overlapping
  // pages are reused and URLs outside the window are revoked immediately.
  useEffect(() => {
    let cancelled = false;
    const renderTasks = new Set<{ cancel: () => void }>();
    const thumbnailBatchStartedAt = window.performance.now();
    let renderedCount = 0;
    let failedCount = 0;

    void (async () => {
      const doc = getDocument();
      if (!doc || pageCount === 0) return;
      const activeDoc = doc;

      // Keep state writes out of the synchronous effect body while still
      // invalidating stale document generations deterministically.
      await Promise.resolve();
      if (cancelled) return;

      if (thumbnailGenerationRef.current !== docReady) {
        for (const url of urlsRef.current.values()) URL.revokeObjectURL(url);
        urlsRef.current.clear();
        thumbnailGenerationRef.current = docReady;
        setThumbnails({ generation: docReady, urls: {} });
      }

      const desiredIndices = new Set(thumbnailWindow.indices);
      for (const [pageIndex, url] of urlsRef.current) {
        if (desiredIndices.has(pageIndex)) continue;
        URL.revokeObjectURL(url);
        urlsRef.current.delete(pageIndex);
      }

      setThumbnails({
        generation: docReady,
        urls: Object.fromEntries(urlsRef.current),
      });

      const pending = thumbnailWindow.indices.filter(
        (pageIndex) => !urlsRef.current.has(pageIndex),
      );

      async function renderOne(pageIndex: number) {
        try {
          const page = await activeDoc.getPage(pageIndex + 1);
          if (cancelled) return;
          const viewport = page.getViewport({ scale: THUMBNAIL_SCALE });
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) {
            failedCount += 1;
            return;
          }
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          context.fillStyle = "#FFFFFF";
          context.fillRect(0, 0, canvas.width, canvas.height);

          const renderTask = page.render({
            canvas,
            canvasContext: context,
            viewport,
          });
          renderTasks.add(renderTask);
          try {
            await renderPageWithTimeout(renderTask, pageIndex + 1);
          } finally {
            renderTasks.delete(renderTask);
          }
          if (cancelled) {
            canvas.width = 0;
            canvas.height = 0;
            return;
          }

          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.7),
          );
          canvas.width = 0;
          canvas.height = 0;
          if (!blob || cancelled || !desiredIndices.has(pageIndex)) return;

          const previousUrl = urlsRef.current.get(pageIndex);
          if (previousUrl) URL.revokeObjectURL(previousUrl);
          const url = URL.createObjectURL(blob);
          urlsRef.current.set(pageIndex, url);
          renderedCount += 1;
          setThumbnails({
            generation: docReady,
            urls: Object.fromEntries(urlsRef.current),
          });
        } catch {
          if (!cancelled) failedCount += 1;
          // Best-effort: a page without a thumbnail is still selectable,
          // so one failed raster never takes down the rail.
        }
      }

      async function worker() {
        while (pending.length > 0 && !cancelled) {
          const next = pending.shift();
          if (next === undefined) return;
          await renderOne(next);
        }
      }

      await Promise.all(
        Array.from({ length: THUMBNAIL_CONCURRENCY }, () => worker()),
      );
      if (!cancelled) {
        onPerformanceSample?.({
          durationMs: window.performance.now() - thumbnailBatchStartedAt,
          pageCount,
          renderedCount,
          failedCount,
          mountedRowCount: thumbnailWindow.indices.length,
          virtualized: thumbnailWindow.virtualized,
        });
      }
    })();

    return () => {
      cancelled = true;
      for (const task of renderTasks) {
        try {
          task.cancel();
        } catch {
          // Best-effort: a render that already settled may reject cancellation.
        }
      }
    };
  }, [
    docReady,
    pageCount,
    getDocument,
    thumbnailWindow.endIndexExclusive,
    thumbnailWindow.startIndex,
    thumbnailWindow.indices,
    thumbnailWindow.virtualized,
    onPerformanceSample,
  ]);

  useEffect(
    () => () => {
      for (const url of urlsRef.current.values()) URL.revokeObjectURL(url);
      urlsRef.current.clear();
      if (scrollMetricsFrameRef.current !== null) {
        cancelAnimationFrame(scrollMetricsFrameRef.current);
        scrollMetricsFrameRef.current = null;
      }
    },
    [],
  );

  function onListScroll(event: UIEvent<HTMLUListElement>) {
    const list = event.currentTarget;
    if (scrollMetricsFrameRef.current !== null) return;
    scrollMetricsFrameRef.current = requestAnimationFrame(() => {
      scrollMetricsFrameRef.current = null;
      setScrollMetrics({
        top: list.scrollTop,
        height: Math.max(1, list.clientHeight),
      });
    });
  }

  return { visibleThumbnails, thumbnailWindow, listRef, onListScroll };
}
