"use client";

// Finish page preview (Workspace Premium Refinement V1.0, Batch D1):
// one bounded render of the current revision — the view-context
// current page when it still resolves, otherwise page 1. The preview
// is orientation only: failure is non-blocking (quiet placeholder,
// Download stays available) because download validation, not the
// preview, is the integrity gate. Client-only, in-memory blob URL,
// nothing stored or sent anywhere.

import { useEffect, useRef, useState } from "react";
import {
  clampRenderScaleToMaxDimension,
  clampRenderScaleToPixelBudget,
  openPdfJsDocument,
  renderPageWithTimeout,
  withPageTimeout,
} from "@/lib/pdf/pdfjs";
import { workspacePagePosition } from "@/lib/pdf/workspace/viewContext";
import {
  useWorkspaceDocument,
  useWorkspaceViewContext,
} from "./WorkspaceDocumentProvider";

const PREVIEW_MAX_DIMENSION_PX = 640;
const PREVIEW_MAX_PIXELS = PREVIEW_MAX_DIMENSION_PX * PREVIEW_MAX_DIMENSION_PX;
const PREVIEW_PAGE_TIMEOUT_MS = 20_000;

type PreviewState = {
  generation: string;
  status: "ready" | "failed";
  url: string | null;
};

export function WorkspaceFinishPreview() {
  const { document } = useWorkspaceDocument();
  const { viewContext } = useWorkspaceViewContext();
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const generationRef = useRef(0);

  const visiblePageIds = document
    ? document.session.state.document.pages
        .filter((page) => !page.deleted)
        .map((page) => page.id)
    : [];
  const position = workspacePagePosition(
    visiblePageIds,
    viewContext.currentPageId,
  );
  const pageIndex = position.index >= 0 ? position.index : 0;
  const pageCount = document?.revision.pageCount ?? 0;
  const generation = document
    ? `${document.id}:${document.revision.number}:${pageIndex}`
    : "";
  const revisionBytes = document?.revision.bytes;

  useEffect(() => {
    if (!generation || !revisionBytes) return;
    const generationNumber = generationRef.current + 1;
    generationRef.current = generationNumber;
    let cancelled = false;
    let objectUrl: string | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null =
      null;
    let pdfDocument: Awaited<ReturnType<typeof openPdfJsDocument>> | null =
      null;

    const isCurrent = () =>
      !cancelled && generationRef.current === generationNumber;

    void (async () => {
      try {
        // Copy before pdf.js: the parser may detach the buffer it is
        // handed, and the revision bytes must stay intact for the
        // download validation that follows.
        const copy = new Uint8Array(revisionBytes).slice();
        pdfDocument = await openPdfJsDocument(copy);
        if (!isCurrent()) return;
        const page = await withPageTimeout(
          pdfDocument.getPage(pageIndex + 1),
          pageIndex + 1,
          PREVIEW_PAGE_TIMEOUT_MS,
          "load for preview",
        );
        if (!isCurrent()) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = clampRenderScaleToPixelBudget(
          clampRenderScaleToMaxDimension(
            2,
            baseViewport.width,
            baseViewport.height,
            PREVIEW_MAX_DIMENSION_PX,
          ),
          baseViewport.width,
          baseViewport.height,
          PREVIEW_MAX_PIXELS,
        );
        const viewport = page.getViewport({ scale });
        canvas = window.document.createElement("canvas");
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Preview canvas unavailable.");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, canvas.width, canvas.height);
        renderTask = page.render({ canvas, canvasContext: context, viewport });
        await renderPageWithTimeout(renderTask, pageIndex + 1);
        if (!isCurrent()) return;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas?.toBlob(resolve, "image/jpeg", 0.8),
        );
        if (!blob) throw new Error("Preview image unavailable.");
        if (!isCurrent()) return;
        objectUrl = URL.createObjectURL(blob);
        setPreview({ generation, status: "ready", url: objectUrl });
      } catch {
        // Non-blocking by design: a hostile or unusual page shows the
        // placeholder; Download validation remains the gate.
        if (isCurrent()) {
          setPreview({ generation, status: "failed", url: null });
        }
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (pdfDocument) {
          try {
            await pdfDocument.cleanup();
          } catch {
            // Best-effort cleanup only.
          }
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // The render may already have settled.
      }
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [generation, pageIndex, revisionBytes]);

  if (!document || pageCount <= 0) return null;

  const current =
    preview && preview.generation === generation ? preview : null;

  return (
    <figure
      data-workspace-finish-preview
      data-workspace-finish-preview-status={
        current ? current.status : "loading"
      }
      data-workspace-finish-preview-page={pageIndex + 1}
      className="mx-auto w-full max-w-[280px] md:mx-0 md:max-w-none"
    >
      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.04)]">
        {current?.status === "ready" && current.url ? (
          // Decorative: the page label below carries the meaning, and
          // no document text leaks into alt text or the a11y tree.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={current.url}
            alt=""
            className="h-full w-full object-contain"
          />
        ) : current?.status === "failed" ? (
          <p className="px-4 text-center text-xs leading-5 text-[var(--text-muted)]">
            Preview unavailable for this PDF
          </p>
        ) : (
          <p
            aria-hidden="true"
            className="px-4 text-center text-xs leading-5 text-[var(--text-muted)]"
          >
            Preparing preview…
          </p>
        )}
      </div>
      <figcaption className="mt-2 text-center text-xs font-bold text-[var(--text-secondary)] md:text-left">
        Page {pageIndex + 1} of {pageCount}
      </figcaption>
    </figure>
  );
}
