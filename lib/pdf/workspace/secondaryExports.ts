// Workspace Finish secondary (side) exports — Workspace Premium
// Refinement V1.0, Batch D2.
//
// A side-export runs on a caller-owned copy of the current revision
// bytes and produces a download in another format (text, JPG images,
// Word). It is deliberately NOT part of the workspace lifecycle:
//   - it never creates a revision and never touches history,
//     checkpoints, undo/redo, activeArea, or lifecycle state;
//   - it never records a recent file and never sends analytics
//     (reusing standalone tool events would pollute those funnels,
//     and new event names need allowlist/migration work — owner
//     decision deferred, so D2 v1 measures nothing);
//   - failure or cancel leaves Finish and the document exactly as
//     before, and the primary Download PDF stays available.
// This module therefore imports no session/history/analytics/recent
// code at all (pinned by tests/workspace-secondary-exports.test.ts).
//
// Snapshot guard: the caller captures {documentId, revisionNumber}
// at start; if the document or revision changed before the export
// finished (undo, new revision, clear), the result is discarded
// instead of downloading stale output.
//
// Engines are lazy: every engine (extract text, PDF-to-images,
// JSZip, PDF-to-Word) is loaded with a dynamic import() inside the
// export call, so the Finish route's initial JS does not grow for
// users who never side-export (route-js budget + import pin test).

import { sanitizeFileStem } from "../sanitizeFileName.ts";
import {
  buildTxtFromEntries,
  isEffectivelyEmpty,
  selectPageEntries,
} from "../textExtraction.ts";

export type SecondaryExportKind = "text" | "images" | "word";

export type SecondaryExportSnapshot = {
  documentId: string;
  revisionNumber: number;
};

export type SecondaryExportOutcome =
  | { status: "downloaded"; fileName: string; detail: string }
  | { status: "empty-text"; detail: string }
  | { status: "stale"; detail: string }
  | { status: "cancelled"; detail: string }
  | { status: "failed"; detail: string };

export const SECONDARY_EXPORT_STALE_DETAIL =
  "Your PDF changed while exporting, so the older export was not downloaded.";
export const SECONDARY_EXPORT_CANCELLED_DETAIL =
  "Export cancelled. Your PDF is unchanged.";
export const SECONDARY_EXPORT_EMPTY_TEXT_DETAIL =
  "No selectable text found — this PDF may be scanned images.";

/** Fixed Finish JPG defaults (standalone keeps its own prefs UI). */
export const SECONDARY_IMAGES_DPI = 150;
export const SECONDARY_IMAGES_QUALITY = 0.85;
/** Mirrors the standalone PDF-to-JPG large-document thresholds. */
export const SECONDARY_IMAGES_WARN_PAGE_COUNT = 150;
export const SECONDARY_IMAGES_WARN_BYTE_LENGTH = 40 * 1024 * 1024;

/**
 * Stem for side-export filenames, derived from the Finish name input
 * exactly like the primary download name (workspaceDownloadFileName),
 * so `report.pdf` in Finish exports `report-text.txt`, `report.docx`.
 */
export function secondaryExportStem(finishName: string): string {
  return sanitizeFileStem(
    finishName.replace(/\.pdf$/i, ""),
    "lumeo-finished",
  );
}

export function secondaryTextFileName(stem: string): string {
  return `${stem}-text.txt`;
}

export function secondaryImagesZipFileName(stem: string): string {
  return `${stem}-pages.zip`;
}

export function secondaryWordFileName(stem: string): string {
  return `${stem}.docx`;
}

export function isSecondarySnapshotCurrent(
  snapshot: SecondaryExportSnapshot,
  current: SecondaryExportSnapshot | null,
): boolean {
  return (
    current !== null &&
    current.documentId === snapshot.documentId &&
    current.revisionNumber === snapshot.revisionNumber
  );
}

/**
 * Memory-honesty warning shown before a large JPG export starts.
 * All page images plus the ZIP are held in memory at once (no
 * streaming is claimed), so above the standalone thresholds the user
 * is told plainly and can cancel before anything renders.
 */
export function secondaryImagesWarning(input: {
  pageCount: number;
  byteLength: number;
}): string | null {
  const manyPages = input.pageCount > SECONDARY_IMAGES_WARN_PAGE_COUNT;
  const largeFile = input.byteLength > SECONDARY_IMAGES_WARN_BYTE_LENGTH;
  if (!manyPages && !largeFile) return null;
  const sizeNote = manyPages
    ? `This PDF has ${input.pageCount} pages.`
    : "This PDF is a large file.";
  return `${sizeNote} Every page image and the ZIP are held in memory at once, so this may be slow or run out of memory on this device. Continue anyway?`;
}

// --- Busy / cancel state machine (pure; the component renders it) ---

export type SecondaryExportPhase = "idle" | "warning" | "running";

export type SecondaryExportState = {
  kind: SecondaryExportKind | null;
  phase: SecondaryExportPhase;
  /** Snapshot the current/last export belongs to (stale-outcome key). */
  snapshot: SecondaryExportSnapshot | null;
  progress: string;
  outcome: SecondaryExportOutcome | null;
};

export const INITIAL_SECONDARY_EXPORT_STATE: SecondaryExportState = {
  kind: null,
  phase: "idle",
  snapshot: null,
  progress: "",
  outcome: null,
};

export type SecondaryExportAction =
  | {
      type: "warn";
      kind: SecondaryExportKind;
      snapshot: SecondaryExportSnapshot;
      warning: string;
    }
  | {
      type: "start";
      kind: SecondaryExportKind;
      snapshot: SecondaryExportSnapshot;
      progress: string;
    }
  | { type: "progress"; progress: string }
  | { type: "finish"; outcome: SecondaryExportOutcome }
  | { type: "reset" };

/**
 * One export at a time: `warn`/`start` are refused while another
 * export is warning or running, so a double-click (or clicking a
 * second format mid-export) can never start overlapping work.
 */
export function secondaryExportReducer(
  state: SecondaryExportState,
  action: SecondaryExportAction,
): SecondaryExportState {
  switch (action.type) {
    case "warn":
      if (state.phase !== "idle") return state;
      return {
        kind: action.kind,
        phase: "warning",
        snapshot: action.snapshot,
        progress: action.warning,
        outcome: null,
      };
    case "start":
      if (state.phase === "running") return state;
      if (state.phase === "warning" && state.kind !== action.kind) {
        return state;
      }
      return {
        kind: action.kind,
        phase: "running",
        snapshot: action.snapshot,
        progress: action.progress,
        outcome: null,
      };
    case "progress":
      if (state.phase !== "running") return state;
      return { ...state, progress: action.progress };
    case "finish":
      return { ...state, phase: "idle", progress: "", outcome: action.outcome };
    case "reset":
      return INITIAL_SECONDARY_EXPORT_STATE;
  }
}

// --- Download + shared plumbing ---

export type SecondaryDownload = (blob: Blob, fileName: string) => void;

/** Browser download click; revoke is delayed so Safari keeps the blob. */
export function downloadSecondaryBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 800);
}

type SecondaryExportBaseInput = {
  /** Caller-owned copy of the revision bytes (engines may detach it). */
  bytes: ArrayBuffer;
  /** Sanitized stem from secondaryExportStem(). */
  stem: string;
  snapshot: SecondaryExportSnapshot;
  /** Reads the live snapshot at completion time for the stale guard. */
  getCurrentSnapshot: () => SecondaryExportSnapshot | null;
  signal?: AbortSignal;
  download?: SecondaryDownload;
};

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function failureOutcome(
  error: unknown,
  fallback: string,
): SecondaryExportOutcome {
  if (isAbort(error)) {
    return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
  }
  const detail =
    error instanceof Error && error.message ? error.message : fallback;
  return { status: "failed", detail };
}

// --- Extract Text (.txt) ---

export type SecondaryTextDeps = {
  loadEngine?: () => Promise<typeof import("../extractTextEngine.ts")>;
};

export async function exportSecondaryText(
  input: SecondaryExportBaseInput & {
    onProgress?: (pageNumber: number, totalPages: number) => void;
  },
  deps: SecondaryTextDeps = {},
): Promise<SecondaryExportOutcome> {
  const download = input.download ?? downloadSecondaryBlob;
  let engine: Awaited<
    ReturnType<NonNullable<SecondaryTextDeps["loadEngine"]>>
  > | null = null;
  try {
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    engine = deps.loadEngine
      ? await deps.loadEngine()
      : await import("../extractTextEngine.ts");
    const result = await engine.extractPdfText(input.bytes, {
      signal: input.signal,
      onProgress: input.onProgress,
    });
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    if (!isSecondarySnapshotCurrent(input.snapshot, input.getCurrentSnapshot())) {
      return { status: "stale", detail: SECONDARY_EXPORT_STALE_DETAIL };
    }
    if (isEffectivelyEmpty(result.pageTexts)) {
      // Never present an empty .txt as success.
      return { status: "empty-text", detail: SECONDARY_EXPORT_EMPTY_TEXT_DETAIL };
    }
    const content = buildTxtFromEntries(
      selectPageEntries(result.pageTexts, null),
    );
    const fileName = secondaryTextFileName(input.stem);
    download(new Blob([content], { type: "text/plain" }), fileName);
    const unreadable = result.unreadablePages.length;
    return {
      status: "downloaded",
      fileName,
      detail:
        unreadable > 0
          ? `Text download prepared. ${unreadable} page${unreadable === 1 ? "" : "s"} could not be read and ${unreadable === 1 ? "is" : "are"} marked in the file.`
          : "Text download prepared.",
    };
  } catch (error) {
    if (!isAbort(error) && engine?.isEncryptedPdfError(error)) {
      return {
        status: "failed",
        detail: "This file appears to be password-protected or encrypted.",
      };
    }
    return failureOutcome(
      error,
      "Text could not be extracted. Your PDF is still open in this workspace.",
    );
  }
}

// --- PDF to JPG (all pages, 150 DPI, q0.85; single JPG or ZIP) ---

export type SecondaryImagesDeps = {
  loadEngine?: () => Promise<typeof import("../pdfToImagesEngine.ts")>;
  loadZip?: () => Promise<{
    default: new () => {
      file: (name: string, blob: Blob) => void;
      generateAsync: (options: { type: "blob" }) => Promise<Blob>;
    };
  }>;
  revokeObjectUrl?: (url: string) => void;
};

export async function exportSecondaryImages(
  input: SecondaryExportBaseInput & {
    pageCount: number;
    onProgress?: (pageNumber: number, totalPages: number) => void;
  },
  deps: SecondaryImagesDeps = {},
): Promise<SecondaryExportOutcome> {
  const download = input.download ?? downloadSecondaryBlob;
  const revoke =
    deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
  let renderedUrls: string[] = [];
  try {
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    const engine = deps.loadEngine
      ? await deps.loadEngine()
      : await import("../pdfToImagesEngine.ts");
    // Load JSZip up front for multi-page exports so a chunk failure
    // surfaces before rendering, not after minutes of page renders.
    const zipModule =
      input.pageCount > 1
        ? deps.loadZip
          ? await deps.loadZip()
          : await import("jszip")
        : null;

    const images = await engine.renderPdfPagesToImages(input.bytes, {
      dpi: SECONDARY_IMAGES_DPI,
      format: "jpeg",
      quality: SECONDARY_IMAGES_QUALITY,
      stem: input.stem,
      singlePageFileName: `${input.stem}-page-1.jpg`,
      signal: input.signal,
      onPageComplete: (index, total) => input.onProgress?.(index + 1, total),
    });
    renderedUrls = images.map((image) => image.url);

    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    if (!isSecondarySnapshotCurrent(input.snapshot, input.getCurrentSnapshot())) {
      return { status: "stale", detail: SECONDARY_EXPORT_STALE_DETAIL };
    }

    if (images.length === 1) {
      download(images[0].blob, images[0].fileName);
      return {
        status: "downloaded",
        fileName: images[0].fileName,
        detail: "JPG download prepared.",
      };
    }

    if (!zipModule) throw new Error("ZIP export is unavailable.");
    const zip = new zipModule.default();
    images.forEach((image) => zip.file(image.fileName, image.blob));
    const zipBlob = await zip.generateAsync({ type: "blob" });
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    if (!isSecondarySnapshotCurrent(input.snapshot, input.getCurrentSnapshot())) {
      return { status: "stale", detail: SECONDARY_EXPORT_STALE_DETAIL };
    }
    const fileName = secondaryImagesZipFileName(input.stem);
    download(zipBlob, fileName);
    return {
      status: "downloaded",
      fileName,
      detail: `ZIP download prepared with ${images.length} page images.`,
    };
  } catch (error) {
    return failureOutcome(
      error,
      "Page images could not be created. Your PDF is still open in this workspace.",
    );
  } finally {
    // The download helper creates its own object URL from the blob,
    // so the engine's per-page URLs are always released here.
    renderedUrls.forEach((url) => revoke(url));
  }
}

// --- PDF to Word (.docx) ---

export type SecondaryWordDeps = {
  loadWord?: () => Promise<{
    convert: (
      file: File,
      options: { onProgress?: (message: string) => void },
      signal: AbortSignal,
    ) => Promise<{ blob: Blob }>;
    normalizeError: (error: unknown) => { code: string; message: string };
  }>;
};

async function loadWordEngine(): Promise<
  NonNullable<SecondaryWordDeps["loadWord"]> extends () => Promise<infer T>
    ? T
    : never
> {
  const [{ ConversionCoordinator }, { BrowserPdfToWordEngine }, errors] =
    await Promise.all([
      import("../../conversion/ConversionCoordinator.ts"),
      import("../../conversion/browser/BrowserPdfToWordEngine.ts"),
      import("../../conversion/errors.ts"),
    ]);
  const coordinator = new ConversionCoordinator(new BrowserPdfToWordEngine());
  return {
    convert: async (file, options, signal) => {
      const result = await coordinator.convert(
        { file },
        {
          onProgress: (progress) => options.onProgress?.(progress.message),
        },
        signal,
      );
      return { blob: result.blob };
    },
    normalizeError: (error) => {
      const normalized = errors.normalizeConversionError(error);
      return { code: normalized.code, message: normalized.message };
    },
  };
}

export async function exportSecondaryWord(
  input: SecondaryExportBaseInput & {
    onProgress?: (message: string) => void;
  },
  deps: SecondaryWordDeps = {},
): Promise<SecondaryExportOutcome> {
  const download = input.download ?? downloadSecondaryBlob;
  let normalizeError:
    | ((error: unknown) => { code: string; message: string })
    | null = null;
  try {
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    const word = deps.loadWord ? await deps.loadWord() : await loadWordEngine();
    normalizeError = word.normalizeError;
    // Name the input File with the Finish stem so the engine's own
    // derived .docx stem matches; the download name is forced below
    // for consistency with the other side-exports regardless.
    const file = new File([input.bytes], `${input.stem}.pdf`, {
      type: "application/pdf",
    });
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    if (input.signal?.aborted) controller.abort();
    else input.signal?.addEventListener("abort", forwardAbort, { once: true });
    let result: { blob: Blob };
    try {
      result = await word.convert(
        file,
        { onProgress: input.onProgress },
        controller.signal,
      );
    } finally {
      input.signal?.removeEventListener("abort", forwardAbort);
    }
    if (input.signal?.aborted) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    if (!isSecondarySnapshotCurrent(input.snapshot, input.getCurrentSnapshot())) {
      return { status: "stale", detail: SECONDARY_EXPORT_STALE_DETAIL };
    }
    const fileName = secondaryWordFileName(input.stem);
    download(result.blob, fileName);
    return {
      status: "downloaded",
      fileName,
      detail: "Word download prepared.",
    };
  } catch (error) {
    if (input.signal?.aborted || isAbort(error)) {
      return { status: "cancelled", detail: SECONDARY_EXPORT_CANCELLED_DETAIL };
    }
    if (normalizeError) {
      const normalized = normalizeError(error);
      if (normalized.code === "cancelled") {
        return {
          status: "cancelled",
          detail: SECONDARY_EXPORT_CANCELLED_DETAIL,
        };
      }
      // Surface the engine's own honest copy (size/page-count/
      // unsupported-browser/encrypted), exactly like the standalone.
      return { status: "failed", detail: normalized.message };
    }
    return failureOutcome(
      error,
      "Word conversion could not be completed. Your PDF is still open in this workspace.",
    );
  }
}
