// Shared Extract Text engine (Workspace Premium Refinement V1.0,
// Batch D2). This is the exact per-page extraction loop that used to
// live inline in components/pdf/ExtractTextTool.tsx, extracted so the
// standalone tool and the Workspace Finish side-export share one
// implementation instead of drifting copies. Behaviour is identical
// for the standalone consumer: same page timeout, same unreadable-page
// isolation marker, same yield between pages, same document cleanup.
// The only additions are optional progress reporting and an optional
// AbortSignal (checked between pages) for the Finish side-export;
// the standalone tool passes neither, so its behaviour is unchanged.
//
// Everything stays in the browser: bytes are parsed locally with
// pdf.js, nothing is uploaded, stored, or logged.

import { openPdfJsDocument, withPageTimeout } from "./pdfjs.ts";
import { joinTextItems } from "./textExtraction.ts";

export const PAGE_EXTRACT_TIMEOUT_MS = 15_000;

export const UNREADABLE_PAGE_TEXT =
  "[This page could not be read -- it may use an unsupported encoding or a damaged content stream.]";

export type ExtractPdfTextResult = {
  pageTexts: string[];
  /** 1-based page numbers whose text could not be read (marker text). */
  unreadablePages: number[];
  pageCount: number;
};

export type ExtractPdfTextOptions = {
  signal?: AbortSignal;
  /** Called after each page finishes: (pageNumber, totalPages). */
  onProgress?: (pageNumber: number, totalPages: number) => void;
};

type ExtractablePage = {
  getTextContent: () => Promise<{ items: unknown[] }>;
};

type ExtractableDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<ExtractablePage>;
  destroy?: () => Promise<void> | void;
};

export type ExtractPdfTextDeps = {
  openDocument?: (
    data: ArrayBuffer | Uint8Array,
  ) => Promise<ExtractableDocument>;
  yieldBetweenPages?: () => Promise<void>;
};

/** Abort error with the standard name, so callers can classify cancel. */
export function secondaryAbortError(): Error {
  const error = new Error("The export was cancelled.");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Password/encryption classification shared by both consumers' copy.
 * Exactly the standalone tool's original message test, so its error
 * copy selection is unchanged by the extraction.
 */
export function isEncryptedPdfError(error: unknown): boolean {
  return error instanceof Error && /password|encrypt/i.test(error.message);
}

/**
 * Extract selectable text page by page. Each page is isolated: a
 * malformed content stream or unsupported encoding on one page fails
 * or hangs that page alone (marker text, recorded in
 * `unreadablePages`) — the rest of the document still extracts
 * instead of the whole operation dying on one bad page.
 *
 * `bytes` must be a caller-owned copy: pdf.js may detach the buffer
 * it is handed, so never pass bytes that must survive the call.
 */
export async function extractPdfText(
  bytes: ArrayBuffer | Uint8Array,
  options: ExtractPdfTextOptions = {},
  deps: ExtractPdfTextDeps = {},
): Promise<ExtractPdfTextResult> {
  const openDocument =
    deps.openDocument ??
    ((data: ArrayBuffer | Uint8Array) =>
      openPdfJsDocument(data) as Promise<ExtractableDocument>);
  const yieldBetweenPages =
    deps.yieldBetweenPages ??
    (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

  if (options.signal?.aborted) throw secondaryAbortError();

  const doc = await openDocument(bytes);
  const pageTexts: string[] = [];
  const unreadablePages: number[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      if (options.signal?.aborted) throw secondaryAbortError();
      try {
        const page = await withPageTimeout(
          doc.getPage(pageNumber),
          pageNumber,
          PAGE_EXTRACT_TIMEOUT_MS,
          "load",
        );
        const content = await withPageTimeout(
          page.getTextContent(),
          pageNumber,
          PAGE_EXTRACT_TIMEOUT_MS,
          "extract text from",
        );
        pageTexts.push(joinTextItems(content.items as Array<{ str: string }>));
      } catch (pageError) {
        if (isAbortError(pageError)) throw pageError;
        pageTexts.push(UNREADABLE_PAGE_TEXT);
        unreadablePages.push(pageNumber);
      }
      options.onProgress?.(pageNumber, doc.numPages);
      await yieldBetweenPages();
    }
  } finally {
    await doc.destroy?.();
  }

  return { pageTexts, unreadablePages, pageCount: doc.numPages };
}
