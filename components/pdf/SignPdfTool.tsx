"use client";

// components/pdf/SignPdfTool.tsx
//
// Sign PDF workspace -- orchestrates upload, the signature library
// (lib/sign/signatureLibrary), signature creation (SignatureCreator),
// multi-element placement across pages (PlacedElementView +
// lib/sign/useHistoryState for undo/redo), and export (pdf-lib).
//
// Also covers: a page-thumbnail rail for quick navigation on multi-page
// documents.
//
// Zoom/fit are consumed from the shared workspace view context
// (Batch A status-bar controls): the stage scales inside a scrollable
// frame and percentage-positioned elements track it. Deliberately not
// built: a fullscreen viewer mode, PDF-text "sign here" detection, and
// a dark/light theme toggle. "Sign here" detection couldn't be verified working
// end to end and added real complexity (text-layer parsing, viewport
// matrix math) for a feature most PDFs won't even trigger. A theme
// toggle is a site-wide design-system change, not something one tool
// should introduce on its own.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { degrees, PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useAnalytics } from "@/components/analytics/AnalyticsProvider";
import { ContinueWithPdf } from "@/components/pdf/workspace/ContinueWithPdf";
import { WorkspaceDocumentBinding } from "@/components/pdf/workspace/WorkspaceDocumentBinding";
import {
  useWorkspaceDocument,
  useWorkspaceViewContext,
  WorkspaceDraftHistoryBinding,
} from "@/components/pdf/workspace/WorkspaceDocumentProvider";
import {
  L2FileCard,
  L2PanelLabel,
  L2PrivacyNote,
  L2ToolbarButton,
  L2UploadStage,
  L2WorkspaceGrid,
  L2WorkspaceHeader,
  L2WorkspaceInspector,
  L2WorkspacePanel,
  L2WorkspaceStatus,
  L2WorkspaceToolbar,
  ToolActionBar,
  useUnifiedWorkspaceChrome,
} from "@/components/pdf/workspace/ToolWorkspace";
import { PlacedElementView } from "@/components/pdf/sign/PlacedElementView";
import { SignatureCreator, type CreatedSignature } from "@/components/pdf/sign/SignatureCreator";
import { SignatureLibraryPanel } from "@/components/pdf/sign/SignatureLibraryPanel";
import { FileIcon } from "@/components/ui/FileIcon";
import { shouldAttemptOnce } from "@/lib/analytics/state";
import {
  deleteSignature as deleteSignatureFromLibrary,
  listSignatures,
  markSignatureUsed,
  renameSignature as renameSignatureInLibrary,
  saveSignature,
  setDefaultSignature,
} from "@/lib/sign/signatureLibrary";
import type { PlacedElement, PlacedElementType, SavedSignature } from "@/lib/sign/types";
import { deriveSignSemanticHistory } from "@/lib/sign/signSemanticHistory";
import {
  appendPdfSemanticHistory,
  createPdfSemanticHistory,
  type PdfSemanticHistoryJournal,
} from "@/lib/pdf/history/semanticHistory";
import {
  createWorkspaceDocument,
  type WorkspaceDocument,
} from "@/lib/pdf/workspace/model";
import {
  createSignWorkspaceSession,
  projectSignExportState,
} from "@/lib/pdf/workspace/signAdapter";
import { useHistoryState } from "@/lib/sign/useHistoryState";
import { openPdfJsDocument } from "@/lib/pdf/pdfjs";
import { formatBytes as formatFileSize } from "@/lib/pdf/formatBytes";
import { sanitizeFileStem } from "@/lib/pdf/sanitizeFileName";
import { recordRecentFile } from "@/lib/recent-files";
import { copyArrayBuffer } from "@/lib/pdf/arrayBuffer";
import {
  hasPdfMagicBytes,
  isPdfNamedFile,
  checkPdfFileSize,
} from "@/lib/pdf/uploadValidation";
import { createLatestRequestAuthority } from "@/lib/pdf/latestRequestAuthority";
import { signStageWidthPercent } from "@/lib/pdf/workspace/presentation";

type PageSize = { width: number; height: number };

type LoadedPdf = {
  file: File;
  bytes: ArrayBuffer;
  pageCount: number;
  pageSizes: PageSize[];
  workspaceDocument: WorkspaceDocument;
};

// pdfjs's viewport scale maps PDF points to render pixels 1:1 at this
// factor, uniformly for every page -- so it doubles as the pixels-per-point
// conversion for every placed element at export time, no per-element
// bookkeeping needed.
const PAGE_RENDER_SCALE = 1.3;

const DEFAULT_SIGNATURE_WIDTH_PCT = 22;
const DEFAULT_TEXT_WIDTH_PCT = 18;
const DEFAULT_TEXT_HEIGHT_PCT = 4;
const DEFAULT_FONT_SIZE_PT = 20;

type Toast = { id: string; message: string; tone: "success" | "error" };

type SignHistorySnapshot = {
  elements: PlacedElement[];
  semanticHistory: PdfSemanticHistoryJournal;
};

const THUMBNAIL_SCALE = 0.2;

function sanitizePdfFileName(value: string, fallback = "lumeo-signed") {
  const stem = sanitizeFileStem(value.replace(/\.pdf$/i, ""), fallback);
  return `${stem}.pdf`;
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || target.isContentEditable;
}

function SignIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8" fill="none">
      <path d="M6 24c4-1 6-3 9-7s4-8 7-8 1 5-2 9-8 7-12 7c-2 0-3-1-2-1Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 25h5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
    </svg>
  );
}

export default function SignPdfTool() {
  const unifiedChrome = useUnifiedWorkspaceChrome();
  const { availability, track } = useAnalytics();
  const {
    continuationTarget,
    takeContinuation,
  } = useWorkspaceDocument();
  const { viewContext, updateViewContext } = useWorkspaceViewContext();
  const openedTrackedRef = useRef(false);
  const sourceSequenceRef = useRef(1);
  const exportRevisionRef = useRef(0);
  const downloadUrlRef = useRef("");
  const fileLoadAuthorityRef = useRef(createLatestRequestAuthority());

  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  // Workspace view-context page preservation (Batch 2), derived during
  // render with no setState-in-effect sync: the status bar and Sign's
  // own pager/thumbnails share one current page. A local override is
  // keyed by document + context page so a preserved page wins on
  // return to Sign, while Sign pager moves write back to the context.
  const [pageOverride, setPageOverride] = useState<{
    documentId: string;
    contextPageId: string | null;
    index: number;
  } | null>(null);
  const signPageIds = pdf
    ? pdf.workspaceDocument.pages
        .filter((page) => !page.deleted)
        .map((page) => page.id)
    : [];
  const contextPageIndex = viewContext.currentPageId
    ? signPageIds.indexOf(viewContext.currentPageId)
    : -1;
  const pageIndex =
    pdf &&
    pageOverride?.documentId === pdf.workspaceDocument.id &&
    pageOverride.contextPageId === viewContext.currentPageId
      ? Math.min(pageOverride.index, Math.max(0, pdf.pageCount - 1))
      : contextPageIndex >= 0
        ? contextPageIndex
        : 0;
  const setPageIndex = useCallback(
    (updater: number | ((current: number) => number)) => {
      if (!pdf) return;
      const requested =
        typeof updater === "function" ? updater(pageIndex) : updater;
      const index = Math.min(
        Math.max(0, requested),
        Math.max(0, pdf.pageCount - 1),
      );
      setPageOverride({
        documentId: pdf.workspaceDocument.id,
        contextPageId: viewContext.currentPageId,
        index,
      });
      const pageId = signPageIds[index];
      if (pageId && pageId !== viewContext.currentPageId) {
        updateViewContext({ currentPageId: pageId });
      }
    },
    [pageIndex, pdf, signPageIds, updateViewContext, viewContext.currentPageId],
  );
  const [pageImageUrl, setPageImageUrl] = useState("");
  const [pageDisplaySize, setPageDisplaySize] = useState<{ width: number; height: number } | null>(null);
  const [error, setError] = useState("");
  const [pageLoading, setPageLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [exportedBytes, setExportedBytes] = useState<ArrayBuffer | null>(null);
  const [downloadName, setDownloadName] = useState("lumeo-signed.pdf");
  const [outputName, setOutputName] = useState("lumeo-signed.pdf");
  const [workspaceExportState, setWorkspaceExportState] = useState<
    "idle" | "exporting" | "exported" | "error"
  >("idle");

  const {
    state: signHistoryState,
    set: setSignHistoryState,
    undo: undoSignHistory,
    redo: redoSignHistory,
    canUndo,
    canRedo,
    reset: resetSignHistory,
    getCurrent: getCurrentSignHistoryState,
  } = useHistoryState<SignHistorySnapshot>({
    elements: [],
    semanticHistory: createPdfSemanticHistory(),
  });
  const elements = signHistoryState.elements;
  const invalidatePublishedExport = useCallback(() => {
    exportRevisionRef.current += 1;
    setWorkspaceExportState("idle");
    if (downloadUrlRef.current) {
      URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = "";
    }
    setDownloadUrl("");
    setExportedBytes(null);
  }, []);
  // Preserve Sign's exact existing setElements contract and ref-backed
  // useHistoryState authority. The semantic journal travels inside the same
  // snapshot, so one placement/drag/edit is still one undo step.
  const setElements = useCallback(
    (
      updater:
        | PlacedElement[]
        | ((current: PlacedElement[]) => PlacedElement[]),
    ) => {
      invalidatePublishedExport();
      setSignHistoryState((current) => {
        const nextElements =
          typeof updater === "function"
            ? (updater as (items: PlacedElement[]) => PlacedElement[])(
                current.elements,
              )
            : updater;
        const semanticDrafts = deriveSignSemanticHistory(
          current.elements,
          nextElements,
        );
        return {
          elements: nextElements,
          semanticHistory: appendPdfSemanticHistory(
            current.semanticHistory,
            semanticDrafts,
          ),
        };
      });
    },
    [invalidatePublishedExport, setSignHistoryState],
  );
  const resetElements = useCallback(
    (nextElements: PlacedElement[]) => {
      invalidatePublishedExport();
      resetSignHistory({
        elements: nextElements,
        semanticHistory: createPdfSemanticHistory(),
      });
    },
    [invalidatePublishedExport, resetSignHistory],
  );
  const undo = useCallback(() => {
    if (!canUndo) return;
    invalidatePublishedExport();
    undoSignHistory();
  }, [canUndo, invalidatePublishedExport, undoSignHistory]);
  const redo = useCallback(() => {
    if (!canRedo) return;
    invalidatePublishedExport();
    redoSignHistory();
  }, [canRedo, invalidatePublishedExport, redoSignHistory]);
  const workspaceProjection = useMemo(() => {
    if (!pdf) return null;
    const projection = createSignWorkspaceSession({
      history: signHistoryState.semanticHistory,
      sessionId: `sign-${pdf.workspaceDocument.id}`,
      document: pdf.workspaceDocument,
    });
    if (!projection.compatible || workspaceExportState === "idle") {
      return projection;
    }
    return {
      ...projection,
      session: projectSignExportState(
        projection.session,
        workspaceExportState,
      ),
    };
  }, [pdf, signHistoryState.semanticHistory, workspaceExportState]);
  const elementIdCounterRef = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [armedSignature, setArmedSignature] = useState<CreatedSignature | SavedSignature | null>(null);

  const [signatures, setSignatures] = useState<SavedSignature[]>(() => listSignatures());
  const [showCreator, setShowCreator] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);

  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const [stageFrameWidth, setStageFrameWidth] = useState(0);
  useEffect(() => {
    const frame = stageFrameRef.current;
    if (!frame) return;
    const measure = () => setStageFrameWidth(frame.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [pdf, pageDisplaySize]);
  const pageImageUrlRef = useRef("");
  const thumbnailUrlsRef = useRef<Record<number, string>>({});
  // The source PDF is decoded via pdfjs once per uploaded file and kept open
  // here -- both the thumbnail rail and the current-page preview reuse this
  // same document, so paging through Prev/Next never re-parses the file.
  const pdfJsDocRef = useRef<PDFDocumentProxy | null>(null);
  const [docReady, setDocReady] = useState(0);
  const toastTimersRef = useRef<Set<number>>(new Set());

  const pushToast = useCallback((message: string, tone: Toast["tone"] = "success") => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((current) => [...current, { id, message, tone }]);
    const timer = window.setTimeout(() => {
      toastTimersRef.current.delete(timer);
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 2600);
    toastTimersRef.current.add(timer);
  }, []);

  useEffect(() => {
    const shouldAttempt = shouldAttemptOnce({ availability, alreadyAccepted: openedTrackedRef.current });
    if (!shouldAttempt) return;
    const result = track({ eventName: "tool_opened", toolSlug: "sign" });
    if (result.accepted) openedTrackedRef.current = true;
  }, [availability, track]);

  useEffect(() => {
    const toastTimers = toastTimersRef.current;
    const fileLoadAuthority = fileLoadAuthorityRef.current;
    return () => {
      fileLoadAuthority.invalidate();
      if (pageImageUrlRef.current) URL.revokeObjectURL(pageImageUrlRef.current);
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
      Object.values(thumbnailUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      void (pdfJsDocRef.current as (PDFDocumentProxy & { destroy?: () => Promise<void> | void }) | null)?.destroy?.();
      toastTimers.forEach((timer) => window.clearTimeout(timer));
      toastTimers.clear();
    };
  }, []);

  // Opens the source PDF via pdfjs once per uploaded file, keeps it open in
  // pdfJsDocRef for the current-page preview effect below to reuse, and
  // renders a low-res thumbnail for every page so the rail can jump to any
  // page without re-rendering the full-size preview.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      Object.values(thumbnailUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      thumbnailUrlsRef.current = {};
      setThumbnails({});

      const previousDoc = pdfJsDocRef.current;
      pdfJsDocRef.current = null;
      setDocReady(0);
      if (previousDoc) {
        void (previousDoc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
      }

      if (!pdf) return;
      try {
        const doc = await openPdfJsDocument(new Uint8Array(copyArrayBuffer(pdf.bytes)));
        if (cancelled) {
          void (doc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
          return;
        }
        pdfJsDocRef.current = doc;
        setDocReady((current) => current + 1);

        for (let index = 0; index < pdf.pageCount; index += 1) {
          if (cancelled) break;
          const page = await doc.getPage(index + 1);
          const viewport = page.getViewport({ scale: THUMBNAIL_SCALE });
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) continue;
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          context.fillStyle = "#FFFFFF";
          context.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
          if (cancelled || !blob) continue;
          const url = URL.createObjectURL(blob);
          thumbnailUrlsRef.current[index] = url;
          setThumbnails((current) => ({ ...current, [index]: url }));
        }
      } catch {
        // Thumbnails are a navigation convenience -- a failed render just
        // leaves that slot blank, the main preview and export still work.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdf]);

  // Renders the current page to a background image for the placement stage,
  // reusing the already-open pdfjs document from the effect above instead of
  // re-parsing the file on every page turn.
  useEffect(() => {
    if (!pdf || !pdfJsDocRef.current) return;
    const doc = pdfJsDocRef.current;
    let cancelled = false;

    void (async () => {
      setPageLoading(true);
      try {
        const page = await doc.getPage(pageIndex + 1);
        const viewport = page.getViewport({ scale: PAGE_RENDER_SCALE });
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) return;
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: context, viewport }).promise;

        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
        if (cancelled || !blob) return;
        if (pageImageUrlRef.current) URL.revokeObjectURL(pageImageUrlRef.current);
        const url = URL.createObjectURL(blob);
        pageImageUrlRef.current = url;
        setPageImageUrl(url);
        setPageDisplaySize({ width: canvas.width, height: canvas.height });
      } catch {
        setError("This page could not be previewed. Try a different page.");
      } finally {
        if (!cancelled) setPageLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdf, pageIndex, docReady]);

  // Keyboard shortcuts: Ctrl/Cmd+Z undo, Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z
  // redo, Delete/Backspace removes the selected element.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return;
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === "z" && event.shiftKey) {
        event.preventDefault();
        redo();
      } else if (command && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      } else if (command && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        setElements((current) => current.filter((item) => item.id !== selectedId));
        setSelectedId(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [redo, undo, selectedId, setElements]);

  const addFile = useCallback(async (
    files: FileList | File[],
    sharedDocument?: WorkspaceDocument,
  ) => {
    const file = Array.from(files)[0];
    if (!file) return;
    const loadToken = fileLoadAuthorityRef.current.begin();
    setError("");

    if (!isPdfNamedFile(file)) {
      setError("Please choose a PDF file.");
      return;
    }

    const sizeError = checkPdfFileSize(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }

    try {
      const bytes = await file.arrayBuffer();
      if (!fileLoadAuthorityRef.current.isCurrent(loadToken)) return;

      if (!hasPdfMagicBytes(bytes)) {
        setError("This doesn't look like a valid PDF file.");
        return;
      }

      const doc = await PDFDocument.load(copyArrayBuffer(bytes), { ignoreEncryption: false });
      if (!fileLoadAuthorityRef.current.isCurrent(loadToken)) return;
      const pageSizes = doc.getPages().map((page) => {
        const { width, height } = page.getSize();
        return { width, height };
      });
      const pageCount = doc.getPageCount();
      const sourceId = `sign-source-${sourceSequenceRef.current++}`;
      setPdf({
        file,
        bytes,
        pageCount,
        pageSizes,
        workspaceDocument:
          sharedDocument ??
          createWorkspaceDocument(
            `sign-document-${sourceId}`,
            {
              id: sourceId,
              name: file.name,
              byteLength: file.size,
              pageCount,
            },
          ),
      });
      setPageIndex(0);
      resetElements([]);
      setSelectedId(null);
      setDownloadUrl("");
    } catch {
      if (!fileLoadAuthorityRef.current.isCurrent(loadToken)) return;
      setError("This file could not be read. It may be damaged or password-protected.");
    }
  }, [resetElements]);

  useEffect(() => {
    if (pdf || continuationTarget !== "sign") return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const payload = takeContinuation("sign");
      if (!payload || cancelled) return;
      void addFile(
        [payload.file],
        payload.runtime.session.state.document,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [addFile, continuationTarget, pdf, takeContinuation]);

  const startNew = () => {
    fileLoadAuthorityRef.current.invalidate();
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
    if (pageImageUrlRef.current) URL.revokeObjectURL(pageImageUrlRef.current);
    downloadUrlRef.current = "";
    pageImageUrlRef.current = "";
    setPdf(null);
    setPageImageUrl("");
    resetElements([]);
    setSelectedId(null);
    setDownloadUrl("");
    setExportedBytes(null);
    setError("");
    setOutputName("lumeo-signed.pdf");
    setArmedSignature(null);
  };

  function refreshLibrary() {
    setSignatures(listSignatures());
  }

  function handleSaveToLibrary(signature: CreatedSignature) {
    const name = window.prompt("Name this signature", "My signature");
    if (name === null) return;
    const { persisted } = saveSignature({ name, dataUrl: signature.dataUrl, aspectRatio: signature.aspectRatio, source: signature.source });
    refreshLibrary();
    // Report what actually happened -- a swallowed localStorage write
    // failure (quota exceeded, private browsing) used to still show
    // "Signature saved" even though listSignatures() wouldn't have it on
    // the next reload.
    if (persisted) {
      pushToast("Signature saved");
    } else {
      pushToast("Signature ready to use, but couldn't be saved for next time (storage full or unavailable)", "error");
    }
  }

  function armSignature(signature: CreatedSignature | SavedSignature) {
    setArmedSignature(signature);
    setShowCreator(false);
  }

  function handleStageClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!armedSignature || !stageRef.current) return;
    if ((event.target as HTMLElement).closest('[role="button"]')) return;
    const rect = stageRef.current.getBoundingClientRect();
    const xPct = ((event.clientX - rect.left) / rect.width) * 100;
    const yPct = ((event.clientY - rect.top) / rect.height) * 100;
    placeSignatureAt(xPct, yPct);
  }

  function nextElementId() {
    elementIdCounterRef.current += 1;
    return `el-${elementIdCounterRef.current}`;
  }

  function placeSignatureAt(centerXPct: number, centerYPct: number) {
    const active = armedSignature ?? signatures.find((item) => item.isDefault) ?? signatures[0];
    if (!active) {
      pushToast("Create a signature first", "error");
      return;
    }
    const widthPct = DEFAULT_SIGNATURE_WIDTH_PCT;
    const heightPct = widthPct / active.aspectRatio;
    const id = nextElementId();
    const isFromLibrary = "id" in active;
    const signatureId = isFromLibrary ? (active as SavedSignature).id : "";
    setElements((current) => [
      ...current,
      {
        id,
        type: "signature",
        pageIndex,
        xPct: Math.min(100 - widthPct, Math.max(0, centerXPct - widthPct / 2)),
        yPct: Math.min(100 - heightPct, Math.max(0, centerYPct - heightPct / 2)),
        widthPct,
        heightPct,
        rotationDeg: 0,
        signatureId,
        dataUrl: active.dataUrl,
        aspectRatio: active.aspectRatio,
      },
    ]);
    setSelectedId(id);
    if (isFromLibrary) markSignatureUsed(signatureId);
    setArmedSignature(null);
  }

  function addTextElement(type: Exclude<PlacedElementType, "signature">) {
    const defaultText = type === "date" ? new Date().toLocaleDateString() : type === "initials" ? "" : "";
    const id = nextElementId();
    setElements((current) => [
      ...current,
      {
        id,
        type,
        pageIndex,
        xPct: 38,
        yPct: 46,
        widthPct: DEFAULT_TEXT_WIDTH_PCT,
        heightPct: DEFAULT_TEXT_HEIGHT_PCT,
        rotationDeg: 0,
        text: defaultText,
        fontSizePt: DEFAULT_FONT_SIZE_PT,
      },
    ]);
    setSelectedId(id);
  }

  // PlacedElementView now only calls this once per completed gesture (drag,
  // resize, or rotate ends) -- not per pointermove -- so it can push
  // straight to undo history like any other discrete action.
  function patchElement(id: string, patch: Partial<PlacedElement>) {
    setElements((current) => current.map((item) => (item.id === id ? ({ ...item, ...patch } as PlacedElement) : item)));
  }

  const currentPageElements = useMemo(() => elements.filter((item) => item.pageIndex === pageIndex), [elements, pageIndex]);

  async function generateSignedPdf() {
    if (!pdf || elements.length === 0) return;
    setIsGenerating(true);
    setWorkspaceExportState("exporting");
    setError("");
    const exportRevision = exportRevisionRef.current;
    const exportSnapshot = getCurrentSignHistoryState();
    const startedAt = performance.now();
    track({ eventName: "processing_started", toolSlug: "sign" });

    try {
      const doc = await PDFDocument.load(copyArrayBuffer(pdf.bytes));
      const helvetica = await doc.embedFont(StandardFonts.Helvetica);
      const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);
      const pngCache = new Map<string, Uint8Array>();
      // Empty Date/Text/Initials boxes are skipped below -- if every placed
      // element turns out to be one of those, the export would otherwise
      // silently produce a PDF identical to the original with a false
      // "success" toast. Counting what actually got drawn catches that.
      let elementsDrawn = 0;

      for (const element of elements) {
        const page = doc.getPages()[element.pageIndex];
        if (!page) continue;
        const { width: pageWidth, height: pageHeight } = page.getSize();

        if (element.type === "signature") {
          let bytes = pngCache.get(element.dataUrl);
          if (!bytes) {
            const response = await fetch(element.dataUrl);
            bytes = new Uint8Array(await response.arrayBuffer());
            pngCache.set(element.dataUrl, bytes);
          }
          const embedded = await doc.embedPng(bytes);
          const widthPt = (element.widthPct / 100) * pageWidth;
          const heightPt = (element.heightPct / 100) * pageHeight;
          const centerXPt = ((element.xPct + element.widthPct / 2) / 100) * pageWidth;
          const centerYPt = pageHeight - ((element.yPct + element.heightPct / 2) / 100) * pageHeight;

          // pdf-lib's drawImage rotates the image around the (x, y) anchor
          // passed below -- the corner, not the center -- while the on-screen
          // stage rotates around the element's center (CSS transform default).
          // Passing centerXPt/centerYPt-derived corner coordinates straight
          // through with a rotation would visibly shift the signature away
          // from where the user placed it for any non-zero rotation. Solving
          // for the anchor that keeps the rotated box centered on
          // (centerXPt, centerYPt) instead -- verified against the standard
          // 2D rotation-composition identity for angles including 0/90/180/
          // -90/45/-37 before wiring this in.
          const angleDeg = -element.rotationDeg;
          const angleRad = (angleDeg * Math.PI) / 180;
          const cosA = Math.cos(angleRad);
          const sinA = Math.sin(angleRad);
          const x = centerXPt - ((widthPt / 2) * cosA - (heightPt / 2) * sinA);
          const y = centerYPt - ((widthPt / 2) * sinA + (heightPt / 2) * cosA);

          page.drawImage(embedded, {
            x,
            y,
            width: widthPt,
            height: heightPt,
            rotate: degrees(angleDeg),
          });
          elementsDrawn += 1;
        } else if (element.text.trim()) {
          const fontSizePt = element.fontSizePt / PAGE_RENDER_SCALE;
          const xPt = (element.xPct / 100) * pageWidth;
          const topYPt = pageHeight - (element.yPct / 100) * pageHeight;
          const font = element.type === "initials" ? helveticaBold : helvetica;
          page.drawText(element.text, {
            x: xPt,
            y: topYPt - fontSizePt,
            size: fontSizePt,
            font,
            color: rgb(0.07, 0.08, 0.1),
          });
          elementsDrawn += 1;
        }
      }

      if (elementsDrawn === 0) {
        // Not a processing failure -- nothing broke, there was just nothing
        // to draw, so this doesn't go through the processing_failed
        // analytics event (its errorCode enum has no slot for "user hasn't
        // filled anything in yet").
        setError("Every text, date, or initials box is empty. Fill one in, or add a signature, before signing.");
        pushToast("Nothing to sign yet -- fill in your text boxes first", "error");
        setWorkspaceExportState("idle");
        return;
      }

      const bytes = await doc.save();
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const blob = new Blob([buffer], { type: "application/pdf" });
      if (
        exportRevision !== exportRevisionRef.current ||
        exportSnapshot !== getCurrentSignHistoryState()
      ) {
        return;
      }
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
      const url = URL.createObjectURL(blob);
      downloadUrlRef.current = url;
      setExportedBytes(buffer);
      setDownloadUrl(url);
      setDownloadName(sanitizePdfFileName(outputName));
      setWorkspaceExportState("exported");
      track({ eventName: "processing_succeeded", toolSlug: "sign", durationMs: performance.now() - startedAt, success: true });
      recordRecentFile({ tool: "sign", filename: sanitizePdfFileName(outputName), fileSize: blob.size, pageCount: pdf.pageCount });
    } catch {
      if (
        exportRevision !== exportRevisionRef.current ||
        exportSnapshot !== getCurrentSignHistoryState()
      ) {
        return;
      }
      setError("Signing failed. Try a smaller file or fewer elements.");
      pushToast("Could not sign the PDF. Please try again.", "error");
      setWorkspaceExportState("error");
      track({ eventName: "processing_failed", toolSlug: "sign", durationMs: performance.now() - startedAt, success: false, errorCode: "processing_error" });
    } finally {
      setIsGenerating(false);
    }
  }

  function downloadSignedPdf() {
    if (!downloadUrl) return;
    track({ eventName: "download_started", toolSlug: "sign" });
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    pushToast("Signed PDF downloaded");
  }

  if (!pdf) {
    return (
      <section className="l2-workspace grid gap-5 pb-4 lg:pb-0">
        <div className="aura-glass-regular mx-auto w-full max-w-[720px] rounded-[var(--radius-2xl)] p-2 shadow-[var(--v2-elevation-3)]">
          <L2UploadStage
            inputId="sign-pdf-upload"
            accept="application/pdf,.pdf"
            acceptedNote="PDF only · One file"
            multiple={false}
            icon={<SignIcon />}
            buttonLabel="Select PDF"
            onFilesSelected={(files) => {
              void addFile(files);
            }}
          />
        </div>

        <L2PrivacyNote />

        {error ? (
          <div role="alert" className="mx-auto w-full max-w-[720px] rounded-[var(--radius-lg)] border border-[var(--border-danger)]/20 bg-[var(--surface-danger)]/10 p-4 text-sm font-medium text-[var(--text-danger)]">
            {error}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section
      className="l2-workspace-deep grid gap-4 pb-28 lg:pb-6"
      data-sign-semantic-history-count={signHistoryState.semanticHistory.entries.length}
      data-sign-semantic-history-next-sequence={signHistoryState.semanticHistory.nextSequence}
      data-workspace-projection-compatible={workspaceProjection?.compatible ?? false}
      data-workspace-operation-count={workspaceProjection?.compatible ? workspaceProjection.session.state.operationCount : 0}
      data-workspace-lifecycle={workspaceProjection?.compatible ? workspaceProjection.session.state.lifecycle : undefined}
      data-workspace-active-area={workspaceProjection?.compatible ? workspaceProjection.session.state.activeArea : undefined}
      data-workspace-has-unsaved-changes={workspaceProjection?.compatible ? workspaceProjection.session.state.hasUnsavedChanges : undefined}
      data-workspace-projection-reason={workspaceProjection && !workspaceProjection.compatible ? workspaceProjection.reason : undefined}
    >
      <WorkspaceDocumentBinding
        area="sign"
        fileName={pdf.file.name}
        bytes={pdf.bytes}
        pageCount={pdf.pageCount}
        document={pdf.workspaceDocument}
        draftState={workspaceProjection?.compatible ? (workspaceProjection.session.state.hasUnsavedChanges ? "dirty" : "clean") : "unknown"}
        />

      <L2WorkspaceHeader
        title="Sign PDF"
        description={`${pdf.pageCount} page${pdf.pageCount === 1 ? "" : "s"} · ${formatFileSize(pdf.file.size)}`}
      />

      {workspaceProjection?.compatible ? (
        <L2WorkspaceStatus
          activeArea={workspaceProjection.session.state.activeArea}
          operationCount={workspaceProjection.session.state.operationCount}
          operations={workspaceProjection.session.history.operations}
          historyCursor={workspaceProjection.session.state.historyCursor}
        />
      ) : null}

      <WorkspaceDraftHistoryBinding
        canUndo={canUndo}
        canRedo={canRedo}
        undo={undo}
        redo={redo}
      />

      <L2WorkspaceToolbar>
        {!unifiedChrome ? (
          <>
            <L2ToolbarButton onClick={undo} disabled={!canUndo}>
              Undo
            </L2ToolbarButton>
            <L2ToolbarButton onClick={redo} disabled={!canRedo}>
              Redo
            </L2ToolbarButton>
          </>
        ) : null}
        <L2ToolbarButton onClick={startNew}>Start new</L2ToolbarButton>
        {!unifiedChrome ? (
          <span className="ml-auto text-xs font-bold text-[var(--text-subtle)]">{pdf.file.name}</span>
        ) : null}
      </L2WorkspaceToolbar>

      <L2WorkspaceGrid
        main={
          <L2WorkspacePanel>
            {!unifiedChrome ? (
              <L2FileCard
                icon={<FileIcon />}
                name={pdf.file.name}
                meta={`${pdf.pageCount} page${pdf.pageCount === 1 ? "" : "s"} · ${formatFileSize(pdf.file.size)}`}
              />
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-1)]/60 px-3 py-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={pageIndex === 0}
                  onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
                  className="rounded-full border border-[var(--text-primary)]/14 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]/70 transition hover:border-[var(--lumeo-gold)]/40 disabled:opacity-35"
                >
                  ← Prev
                </button>
                <span className="text-xs font-semibold text-[var(--text-primary)]/60">
                  Page {pageIndex + 1} of {pdf.pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageIndex === pdf.pageCount - 1}
                  onClick={() => setPageIndex((current) => Math.min(pdf.pageCount - 1, current + 1))}
                  className="rounded-full border border-[var(--text-primary)]/14 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]/70 transition hover:border-[var(--lumeo-gold)]/40 disabled:opacity-35"
                >
                  Next →
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => addTextElement("date")} className="rounded-full border border-[var(--text-primary)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]/60 transition hover:border-[var(--lumeo-gold)]/40 hover:text-[var(--text-primary)]">
                  + Date
                </button>
                <button type="button" onClick={() => addTextElement("text")} className="rounded-full border border-[var(--text-primary)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]/60 transition hover:border-[var(--lumeo-gold)]/40 hover:text-[var(--text-primary)]">
                  + Text
                </button>
                <button type="button" onClick={() => addTextElement("initials")} className="rounded-full border border-[var(--text-primary)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]/60 transition hover:border-[var(--lumeo-gold)]/40 hover:text-[var(--text-primary)]">
                  + Initials
                </button>
              </div>
            </div>

            <div className="mt-3">
              <L2PanelLabel title="Preview" />
            </div>
            <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--lumeo-gold)]">
              {armedSignature ? "Click anywhere on the page to place it" : "Place your signature"}
            </p>
            <p className="mb-3 mt-1 text-xs text-[var(--text-primary)]/48">
              🔒 Your PDF stays on your device. Drag to move, use the corner handle to resize.
            </p>

            <div className="flex gap-3">
              {pdf.pageCount > 1 ? (
                <div className={`no-scrollbar flex max-h-[26rem] w-16 shrink-0 flex-col gap-2 overflow-y-auto ${unifiedChrome ? "lg:hidden" : ""}`} aria-label="Page thumbnails">
                  {Array.from({ length: pdf.pageCount }, (_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setPageIndex(index)}
                      aria-label={`Go to page ${index + 1}`}
                      aria-current={pageIndex === index}
                      className={`shrink-0 overflow-hidden rounded-md border-2 transition ${
                        pageIndex === index ? "border-[var(--lumeo-gold)]" : "border-[var(--text-primary)]/12 hover:border-[var(--text-primary)]/30"
                      }`}
                    >
                      {thumbnails[index] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbnails[index]} alt={`Page ${index + 1}`} className="block w-full select-none" />
                      ) : (
                        <div className="flex aspect-[3/4] w-full animate-pulse items-center justify-center bg-[var(--text-primary)]/10 text-[9px] text-[var(--text-primary)]/40">
                          {index + 1}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              ) : null}

              {pageLoading || !pageImageUrl || !pageDisplaySize ? (
                <div className="flex h-64 flex-1 animate-pulse items-center justify-center rounded-lg border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-1)]/40 text-sm text-[var(--text-primary)]/40">
                  Loading page preview...
                </div>
              ) : (
                <div
                  ref={stageFrameRef}
                  data-sign-stage-frame
                  className="max-h-[32rem] min-w-0 flex-1 overflow-auto"
                >
                <div
                  ref={stageRef}
                  onClick={handleStageClick}
                  data-sign-stage
                  className={`relative mx-auto overflow-hidden rounded-lg border border-[var(--text-primary)]/12 bg-white ${armedSignature ? "cursor-crosshair" : ""}`}
                  style={{
                    aspectRatio: `${pageDisplaySize.width} / ${pageDisplaySize.height}`,
                    width: `${signStageWidthPercent({
                      zoom: viewContext.zoom,
                      fitMode: viewContext.fitMode,
                      pageAspectRatio:
                        pageDisplaySize.width / pageDisplaySize.height,
                      frameHeightPx: 512,
                      frameWidthPx: stageFrameWidth,
                    })}%`,
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pageImageUrl} alt={`Page ${pageIndex + 1} preview`} className="pointer-events-none block h-full w-full select-none" />

                  {currentPageElements.map((element) => (
                    <PlacedElementView
                      key={element.id}
                      element={element}
                      selected={selectedId === element.id}
                      stageRef={stageRef}
                      onSelect={() => setSelectedId(element.id)}
                      onChange={(patch) => patchElement(element.id, patch)}
                      onDelete={() => {
                        setElements((current) => current.filter((item) => item.id !== element.id));
                        setSelectedId(null);
                      }}
                      onDuplicate={() => {
                        const id = nextElementId();
                        setElements((current) => [
                          ...current,
                          { ...element, id, xPct: Math.min(94 - element.widthPct, element.xPct + 3), yPct: Math.min(94 - element.heightPct, element.yPct + 3) },
                        ]);
                        setSelectedId(id);
                      }}
                      onEditText={
                        element.type !== "signature"
                          ? (text) => setElements((current) => current.map((item) => (item.id === element.id ? ({ ...item, text } as PlacedElement) : item)))
                          : undefined
                      }
                    />
                  ))}
                </div>
                </div>
              )}
            </div>

            {error ? (
              <div role="alert" className="mt-3 rounded-lg border border-[var(--border-danger)]/20 bg-[var(--surface-danger)]/10 p-4 text-sm font-medium text-[var(--text-danger)]">
                {error}
              </div>
            ) : null}
          </L2WorkspacePanel>
        }
        inspector={
          <L2WorkspaceInspector title="Signature" description="Pick a saved signature or create a new one, then click the page to place it.">
            <div className="mt-3">
              {showCreator ? (
                <div>
                  <button type="button" onClick={() => setShowCreator(false)} className="mb-2 text-xs font-semibold text-[var(--text-primary)]/50 hover:text-[var(--text-primary)]">
                    ← Back to saved signatures
                  </button>
                  <SignatureCreator
                    onCreate={(signature) => {
                      armSignature(signature);
                      handleSaveToLibrary(signature);
                    }}
                  />
                </div>
              ) : (
                <SignatureLibraryPanel
                  signatures={signatures}
                  onUse={(signature) => armSignature(signature)}
                  onRename={(id, name) => {
                    renameSignatureInLibrary(id, name);
                    refreshLibrary();
                  }}
                  onDelete={(id) => {
                    deleteSignatureFromLibrary(id);
                    refreshLibrary();
                    pushToast("Signature deleted");
                  }}
                  onSetDefault={(id) => {
                    setDefaultSignature(id);
                    refreshLibrary();
                  }}
                  onCreateNew={() => setShowCreator(true)}
                />
              )}

              {armedSignature ? (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--lumeo-gold)]/30 bg-[var(--lumeo-gold)]/10 px-3 py-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">Ready to place</span>
                  <button type="button" onClick={() => setArmedSignature(null)} className="text-xs font-semibold text-[var(--text-danger)]/80 hover:text-[var(--text-danger)]">
                    Cancel
                  </button>
                </div>
              ) : null}
            </div>

            <div className="mt-3 border-t border-[var(--text-primary)]/10 pt-3">
              <label className="block rounded-lg border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-1)]/50 p-2.5">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-primary)]/34">File name</span>
                <input
                  value={outputName}
                  onChange={(event) => {
                    setOutputName(event.target.value);
                    invalidatePublishedExport();
                  }}
                  className="mt-1.5 w-full rounded-md border border-transparent bg-transparent px-0 py-1 text-sm font-semibold text-[var(--text-primary)] outline-none placeholder:text-[var(--text-primary)]/26 focus:border-b-[var(--lumeo-gold)]/45"
                  placeholder="lumeo-signed.pdf"
                />
              </label>
            </div>
          </L2WorkspaceInspector>
        }
      />

      <ToolActionBar>
        {downloadUrl ? (
          <button
            type="button"
            onClick={downloadSignedPdf}
            className="lumeo-primary-action inline-flex h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--emerald-600)] px-5 text-sm font-bold text-[var(--text-on-accent)] transition hover:-translate-y-0.5 hover:bg-[var(--emerald-500)] active:scale-[0.98] sm:w-auto"
          >
            Download signed PDF
          </button>
        ) : (
          <button
            type="button"
            disabled={elements.length === 0 || isGenerating}
            onClick={() => void generateSignedPdf()}
            className="lumeo-primary-action inline-flex h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--emerald-600)] px-5 text-sm font-bold text-[var(--text-on-accent)] transition hover:-translate-y-0.5 hover:bg-[var(--emerald-500)] disabled:cursor-not-allowed disabled:opacity-[var(--v2-interactive-disabled-opacity)] active:scale-[0.98] sm:w-auto"
          >
            {isGenerating ? "Signing..." : "Sign PDF"}
          </button>
        )}
      </ToolActionBar>

      {downloadUrl && exportedBytes && workspaceProjection?.compatible ? (
        <ContinueWithPdf
          sourceArea="sign"
          fileName={downloadName}
          bytes={exportedBytes}
          pageCount={pdf.pageCount}
          session={workspaceProjection.session}
        />
      ) : null}

      <L2PrivacyNote />

      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-[var(--radius-md)] border px-4 py-2.5 text-sm font-semibold shadow-lg ${
              toast.tone === "success"
                ? "border-[rgba(var(--lumeo-seal-rgb),0.4)] bg-[var(--surface-success)] text-[var(--text-success)]"
                : "border-[var(--border-danger)] bg-[var(--surface-danger)] text-[var(--text-danger)]"
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </section>
  );
}
