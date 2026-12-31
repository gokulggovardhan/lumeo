// Finish download validation (Workspace Premium Refinement V1.0,
// Batch D1): before any download click, the exact bytes about to be
// handed to the browser are re-parsed locally with pdf.js and checked
// against the materialized revision (magic, byte length, page count).
// Fail closed: anything that does not verify does not download, and no
// success is claimed. Everything stays in the browser — no upload, no
// storage, no analytics payload beyond the existing funnel events.
//
// The pure assessor is separated from the pdf.js wrapper so the
// decision table is unit-tested without a worker; the wrapper's opener
// is injectable for the same reason.

import { openPdfJsDocument } from "../pdfjs.ts";
import type { WorkspaceOperation } from "./model.ts";

export const FINISH_VALIDATION_TIMEOUT_MS = 30_000;

export type FinishValidationReason =
  | "empty"
  | "size-mismatch"
  | "not-pdf"
  | "page-count-mismatch"
  | "encrypted"
  | "timeout"
  | "unreadable";

export type FinishValidationResult =
  | { ok: true; pageCount: number }
  | { ok: false; reason: FinishValidationReason };

export type FinishValidationExpectation = {
  byteLength: number;
  pageCount: number;
};

/** `%PDF-` header check on the first bytes, without copying. */
export function hasPdfMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/**
 * Pure decision table. `parsedPageCount` is null before the re-parse
 * (pre-flight: empty/size/magic only) and the pdf.js page count after.
 * Order matters: an empty or wrong-sized payload is rejected before
 * its content is judged, and a non-PDF is never a page-count problem.
 */
export function assessFinishBytes(input: {
  byteLength: number;
  expectedByteLength: number;
  magicOk: boolean;
  parsedPageCount: number | null;
  expectedPageCount: number;
}): FinishValidationResult {
  if (
    !Number.isInteger(input.byteLength) ||
    input.byteLength <= 0 ||
    !Number.isInteger(input.expectedByteLength) ||
    input.expectedByteLength <= 0
  ) {
    return { ok: false, reason: "empty" };
  }
  if (input.byteLength !== input.expectedByteLength) {
    return { ok: false, reason: "size-mismatch" };
  }
  if (!input.magicOk) {
    return { ok: false, reason: "not-pdf" };
  }
  if (input.parsedPageCount !== null) {
    if (
      !Number.isInteger(input.expectedPageCount) ||
      input.expectedPageCount <= 0 ||
      input.parsedPageCount !== input.expectedPageCount
    ) {
      return { ok: false, reason: "page-count-mismatch" };
    }
    return { ok: true, pageCount: input.parsedPageCount };
  }
  // Pre-flight passed; the re-parse still has to confirm the pages.
  return { ok: true, pageCount: input.expectedPageCount };
}

/**
 * A workspace revision is produced by Lumeo tools and must never be
 * encrypted, so a password rejection is a defect path, classified
 * separately from generic corruption. No password prompt is invented
 * in Finish.
 */
export function classifyFinishParseError(
  error: unknown,
): "encrypted" | "unreadable" {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  if (
    name === "PasswordException" ||
    /password|encrypted/i.test(message)
  ) {
    return "encrypted";
  }
  return "unreadable";
}

export type FinishValidationDocument = {
  numPages: number;
  // pdf.js PDFDocumentProxy cleanup (this version has no destroy() on
  // the proxy; loadingTask.destroy() would kill the shared worker).
  cleanup: () => Promise<void> | void;
};

export type FinishValidationDeps = {
  openDocument?: (
    data: Uint8Array,
  ) => Promise<FinishValidationDocument>;
  timeoutMs?: number;
};

/**
 * Re-parse a COPY of the download bytes. pdf.js may detach the buffer
 * it is handed, so the bytes backing the download File are never the
 * bytes given to the parser. Bounded wait: on timeout the result is
 * discarded (fail closed) and a late-arriving document is destroyed.
 */
export async function validateFinishPdf(
  bytes: ArrayBuffer | Uint8Array,
  expected: FinishValidationExpectation,
  deps: FinishValidationDeps = {},
): Promise<FinishValidationResult> {
  const view =
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const preflight = assessFinishBytes({
    byteLength: view.byteLength,
    expectedByteLength: expected.byteLength,
    magicOk: hasPdfMagic(view),
    parsedPageCount: null,
    expectedPageCount: expected.pageCount,
  });
  if (!preflight.ok) return preflight;

  const openDocument =
    deps.openDocument ??
    (async (data: Uint8Array) => {
      const parsed = await openPdfJsDocument(data);
      return {
        numPages: parsed.numPages,
        cleanup: async () => {
          await parsed.cleanup();
        },
      };
    });
  const timeoutMs = deps.timeoutMs ?? FINISH_VALIDATION_TIMEOUT_MS;
  // The copy is the detachment boundary: the parser owns this buffer,
  // the caller's bytes (and the download File built from them) stay
  // intact whatever the worker does.
  const copy = view.slice();

  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const openPromise = (async () => openDocument(copy))();
  // If the wait times out first, destroy the document whenever the
  // worker eventually settles instead of leaking it.
  void openPromise.then(
    (lateDocument) => {
      if (timedOut) {
        void Promise.resolve(lateDocument.cleanup()).catch(() => {});
      }
    },
    () => {},
  );

  let document: FinishValidationDocument | null = null;
  try {
    document = await Promise.race([
      openPromise,
      new Promise<never>((_resolve, reject) => {
        timeoutId = globalThis.setTimeout(() => {
          timedOut = true;
          const error = new Error(
            "Finish validation took too long to verify this PDF.",
          );
          error.name = "FinishValidationTimeoutError";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { name?: unknown }).name ===
        "FinishValidationTimeoutError"
    ) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: classifyFinishParseError(error) };
  } finally {
    if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
  }

  try {
    return assessFinishBytes({
      byteLength: view.byteLength,
      expectedByteLength: expected.byteLength,
      magicOk: true,
      parsedPageCount: document.numPages,
      expectedPageCount: expected.pageCount,
    });
  } finally {
    try {
      await document.cleanup();
    } catch {
      // Cleanup is best-effort; the verdict already stands.
    }
  }
}

export type MeasuredFinishReduction = {
  originalBytes: number;
  outputBytes: number;
  percent: number;
};

/**
 * The only honest reduction figure: measured sizes recorded by the
 * applied (within history cursor) Compress operation, shown only
 * while its output is still exactly the current revision's byte
 * length — i.e. nothing changed the bytes since compressing. Origin
 * size is never compared against current size as "savings": page
 * deletions, additions and edits make that a different claim.
 */
export function measuredFinishReduction(
  operations: readonly WorkspaceOperation[],
  historyCursor: number,
  revisionByteLength: number,
): MeasuredFinishReduction | null {
  const applied = operations.slice(
    0,
    Math.max(0, Math.min(historyCursor, operations.length)),
  );
  let latestCompress: WorkspaceOperation | null = null;
  for (const operation of applied) {
    if (operation.type === "optimize.compress") {
      latestCompress = operation;
    }
  }
  if (!latestCompress) return null;
  const originalBytes = latestCompress.parameters.originalBytes;
  const outputBytes = latestCompress.parameters.outputBytes;
  if (
    typeof originalBytes !== "number" ||
    typeof outputBytes !== "number" ||
    !Number.isFinite(originalBytes) ||
    !Number.isFinite(outputBytes) ||
    originalBytes <= 0 ||
    outputBytes <= 0 ||
    outputBytes !== revisionByteLength ||
    originalBytes <= outputBytes
  ) {
    return null;
  }
  const percent = Math.round((1 - outputBytes / originalBytes) * 100);
  if (percent <= 0) return null;
  return { originalBytes, outputBytes, percent };
}
