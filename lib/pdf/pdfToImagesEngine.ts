// Shared PDF-to-images render engine (Workspace Premium Refinement
// V1.0, Batch D2). This is the exact sequential render loop that used
// to live inline in components/pdf/PdfToJpgTool.tsx `convertPages`,
// extracted so the standalone tool and the Workspace Finish
// side-export share one implementation instead of drifting copies.
// Behaviour is identical for the standalone consumer: scale = dpi/72,
// stored page rotation combined with any user rotation, white fill,
// renderPageWithTimeout, canvas.toBlob (quality omitted for PNG),
// WebP support check, canvas zeroed, one object URL per page, and
// every URL created for a batch revoked if a later page fails.
//
// The only additions are optional progress callbacks (the standalone
// tool maps them to its existing progress copy), an optional
// AbortSignal (checked between pages and wired to the in-flight
// render task's cancel), a single-page filename override for Finish,
// and canvas zeroing in a finally block (the standalone loop skipped
// zeroing on the WebP-unsupported throw; zeroing there too is not
// user-visible). The standalone tool passes no signal, so its
// behaviour is unchanged.
//
// Everything stays in the browser: pages render locally with pdf.js,
// nothing is uploaded, stored, or logged.

import { openPdfJsDocument, renderPageWithTimeout } from "./pdfjs.ts";
import { normalizeRotation } from "./rotation.ts";
import { secondaryAbortError } from "./extractTextEngine.ts";

export type PdfImageFormat = "jpeg" | "png" | "webp";

export type RenderedPdfPageImage = {
  page: number;
  url: string;
  blob: Blob;
  fileName: string;
  size: number;
};

/** Standalone large-file warning thresholds, shared with Finish. */
export const PDF_IMAGE_LARGE_FILE_WARNING_BYTES = 40 * 1024 * 1024;
export const PDF_IMAGE_VERY_LARGE_PAGE_COUNT = 150;

export type RenderPdfPagesOptions = {
  /** 1-based page numbers to render, in order. */
  pages: number[];
  /** Total pages in the document (drives filename zero-padding). */
  totalPages: number;
  dpi: number;
  format: PdfImageFormat;
  quality: number;
  /** Already-sanitized filename stem (consumers sanitize). */
  stem: string;
  /** Per-page user rotation in degrees, keyed by page number. */
  rotations?: Record<number, number>;
  /**
   * Filename for a one-page render. Defaults to `${stem}.${extension}`
   * (the standalone tool's rule); Finish passes its page-suffixed name.
   */
  singlePageFileName?: string;
  signal?: AbortSignal;
  /** Before a page renders: (index, total, pageNumber), index 0-based. */
  onPageStart?: (index: number, total: number, pageNumber: number) => void;
  /** After a page renders: (index, total, pageNumber), index 0-based. */
  onPageComplete?: (index: number, total: number, pageNumber: number) => void;
};

type RenderableViewport = { width: number; height: number };

type RenderablePage = {
  rotate: number;
  getViewport: (options: {
    scale: number;
    rotation: number;
  }) => RenderableViewport;
  render: (options: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: RenderableViewport;
  }) => { promise: Promise<void>; cancel: () => void };
};

export type RenderableDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<RenderablePage>;
  destroy?: () => Promise<void> | void;
};

export type RenderPdfPagesDeps = {
  createCanvas?: () => HTMLCanvasElement;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  renderWithTimeout?: (
    task: { promise: Promise<void>; cancel: () => void },
    pageNumber: number,
  ) => Promise<void>;
  openDocument?: (
    data: ArrayBuffer | Uint8Array,
  ) => Promise<RenderableDocument>;
};

const FORMAT_EXTENSION: Record<PdfImageFormat, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
};

const FORMAT_MIME: Record<PdfImageFormat, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * Render the requested pages of an already-open pdf.js document,
 * sequentially. On any failure or cancel, every object URL created
 * for this batch is revoked before the error propagates, so a failed
 * batch never leaks blob URLs for pages that never reach the caller.
 * The document itself is NOT destroyed here — the caller owns it
 * (the standalone tool keeps it open for thumbnails/preview).
 */
export async function renderPdfPagesToImagesFromDocument(
  doc: RenderableDocument,
  options: RenderPdfPagesOptions,
  deps: RenderPdfPagesDeps = {},
): Promise<RenderedPdfPageImage[]> {
  const createCanvas =
    deps.createCanvas ?? (() => document.createElement("canvas"));
  const createObjectUrl =
    deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeObjectUrl =
    deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const renderWithTimeout = deps.renderWithTimeout ?? renderPageWithTimeout;

  const { pages, format, quality, stem } = options;
  const scale = options.dpi / 72;
  const digits = String(options.totalPages).length;
  const extension = FORMAT_EXTENSION[format];
  const mimeType = FORMAT_MIME[format];

  const results: RenderedPdfPageImage[] = [];
  try {
    for (let index = 0; index < pages.length; index += 1) {
      if (options.signal?.aborted) throw secondaryAbortError();
      const pageNumber = pages[index];
      options.onPageStart?.(index, pages.length, pageNumber);

      const page = await doc.getPage(pageNumber);
      if (options.signal?.aborted) throw secondaryAbortError();
      // Combine the PDF's own stored /Rotate metadata with any manual
      // rotation the user applied, so the exported image reflects both.
      const userRotation = options.rotations?.[pageNumber] ?? 0;
      const effectiveRotation = normalizeRotation(page.rotate + userRotation);
      const viewport = page.getViewport({ scale, rotation: effectiveRotation });
      const canvas = createCanvas();
      try {
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas is not supported in this browser.");
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvas, canvasContext: context, viewport });
        const cancelOnAbort = () => {
          try {
            task.cancel();
          } catch {
            // Best-effort — the render may already be past cancellation.
          }
        };
        options.signal?.addEventListener("abort", cancelOnAbort, {
          once: true,
        });
        try {
          await renderWithTimeout(task, pageNumber);
        } catch (renderError) {
          if (options.signal?.aborted) throw secondaryAbortError();
          throw renderError;
        } finally {
          options.signal?.removeEventListener("abort", cancelOnAbort);
        }
        if (options.signal?.aborted) throw secondaryAbortError();

        const blob = await new Promise<Blob | null>((resolve) =>
          format === "png"
            ? canvas.toBlob(resolve, mimeType)
            : canvas.toBlob(resolve, mimeType, quality),
        );
        if (blob && format === "webp" && blob.type !== "image/webp") {
          throw new Error(
            "WEBP export is not supported in this browser. Try JPG or PNG instead.",
          );
        }
        if (!blob) throw new Error(`Page ${pageNumber} could not be exported.`);

        const fileName =
          pages.length === 1
            ? (options.singlePageFileName ?? `${stem}.${extension}`)
            : `${stem}-page-${String(pageNumber).padStart(digits, "0")}.${extension}`;

        results.push({
          page: pageNumber,
          url: createObjectUrl(blob),
          blob,
          fileName,
          size: blob.size,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      options.onPageComplete?.(index, pages.length, pageNumber);
    }
  } catch (error) {
    // Any pages already rendered in this failed/cancelled batch never
    // reach the caller, so revoke their blob URLs here.
    results.forEach((item) => revokeObjectUrl(item.url));
    throw error;
  }

  return results;
}

/**
 * Open a document from bytes and render pages from it, destroying the
 * document afterwards. `bytes` must be a caller-owned copy: pdf.js
 * may detach the buffer it is handed. `pages` defaults to all pages.
 */
export async function renderPdfPagesToImages(
  bytes: ArrayBuffer | Uint8Array,
  options: Omit<RenderPdfPagesOptions, "pages" | "totalPages"> & {
    pages?: number[];
  },
  deps: RenderPdfPagesDeps = {},
): Promise<RenderedPdfPageImage[]> {
  const openDocument =
    deps.openDocument ??
    ((data: ArrayBuffer | Uint8Array) =>
      openPdfJsDocument(data) as unknown as Promise<RenderableDocument>);
  if (options.signal?.aborted) throw secondaryAbortError();
  const doc = await openDocument(bytes);
  try {
    const pages =
      options.pages ??
      Array.from({ length: doc.numPages }, (_, index) => index + 1);
    return await renderPdfPagesToImagesFromDocument(
      doc,
      { ...options, pages, totalPages: doc.numPages },
      deps,
    );
  } finally {
    await doc.destroy?.();
  }
}
