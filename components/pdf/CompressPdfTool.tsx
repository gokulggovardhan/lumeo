"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PDFDict, PDFDocument, PDFName, PDFRef, rgb, type PDFContext, type PDFPage } from "pdf-lib";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { findEmbeddedJpegs, planEmbeddedJpegResize } from "@/lib/pdf/embeddedImages";
import { validatePdfOutput } from "@/lib/pdf/optimization/validateOutput";
import { compressPdfInBackground } from "@/lib/pdf/optimization/compressionWorkerClient";
import { buildCompressionIntelligence, compressionSamplePageNumbers, wasCompressionPassTried, type CompressionIntelligence } from "@/lib/pdf/compressionIntelligence";
import {
  compressionProfiles as profiles,
  type ColourMode,
  type CompressProfile,
  type ImageQuality,
  type MetadataMode,
} from "@/lib/compressionProfiles";
import {
  MAX_TARGET_PASSES,
  chooseBetterTargetCandidate,
  chooseTargetOutcome,
  createTargetCompressionRequest,
  initialTargetParameters,
  nextTargetStrength,
  parametersForStrength,
  qualityOutlookForTarget,
  requiredReductionPercent,
  shouldFallbackToOriginal,
  targetValueToBytes,
  validateTargetBytes,
  type CompressionMode,
  type TargetCompressionAttempt,
  type TargetOutcome,
  type TargetQualityOutlook,
  type TargetUnit,
} from "@/lib/compressionTarget";
import { useAnalytics } from "@/components/analytics/AnalyticsProvider";
import { ContinueWithPdf } from "@/components/pdf/workspace/ContinueWithPdf";
import { WorkspaceDocumentBinding } from "@/components/pdf/workspace/WorkspaceDocumentBinding";
import { useWorkspaceDocument } from "@/components/pdf/workspace/WorkspaceDocumentProvider";
import {
  L2AdvancedDisclosure,
  L2FileCard,
  L2PanelLabel,
  L2PrivacyNote,
  L2ToolbarButton,
  L2UploadStage,
  L2WorkspaceGrid,
  L2WorkspaceHeader,
  L2WorkspaceInspector,
  L2WorkspacePanel,
  L2WorkspaceToolbar,
  ToolActionBar,
  useUnifiedWorkspaceChrome,
} from "@/components/pdf/workspace/ToolWorkspace";
import { AuraOptionCard, AuraSegmentedControl, AuraStatus } from "@/components/ui/Aura";
import { FileIcon } from "@/components/ui/FileIcon";
import { shouldAttemptOnce } from "@/lib/analytics/state";
import { loadPdfJsModule, renderPageWithTimeout, withPageTimeout } from "@/lib/pdf/pdfjs";
import { formatBytes as formatFileSize } from "@/lib/pdf/formatBytes";
import { sanitizeFileStem } from "@/lib/pdf/sanitizeFileName";
import { copyArrayBuffer, toArrayBuffer } from "@/lib/pdf/arrayBuffer";
import { recordRecentFile } from "@/lib/recent-files";
import {
  hasPdfMagicBytes,
  isPdfNamedFile,
  checkPdfFileSize,
} from "@/lib/pdf/uploadValidation";
import {
  createCompressWorkspaceSession,
  createStandaloneCompressWorkspaceDocument,
} from "@/lib/pdf/workspace/compressAdapter";
import type { WorkspaceDocument } from "@/lib/pdf/workspace/model";
import type { DocumentSession } from "@/lib/pdf/workspace/session";

type ResolutionPreset = "dpi220" | "dpi150" | "dpi96";
type ExpertMode = "profile" | "custom";
type TargetPreset = "50" | "100" | "200" | "400" | "500" | "1024" | "2048" | "custom";
type CompressStage =
  | "Ready"
  | "Analysing document"
  | "Preparing compression plan"
  | "Processing images"
  | "Rebuilding document"
  | "Validating output"
  | "Finalising download"
  | "Download ready";
type Opportunity = "Low" | "Moderate" | "High";
type ResultTone = "success" | "limited" | "larger";

type PageInfo = {
  page: number;
  width: number;
  height: number;
  orientation: "Portrait" | "Landscape";
  label: "A4" | "Letter" | "Custom";
};

type DocumentRisk = {
  title: string;
  description: string;
};

type CompressAnalysis = {
  name: string;
  size: number;
  pageCount: number;
  bytes: ArrayBuffer;
  pageSizeType: "A4" | "Letter" | "Custom" | "Mixed";
  pages: PageInfo[];
  averageBytesPerPage: number;
  estimatedImageHeavyRatio: number;
  intelligence: CompressionIntelligence;
  opportunity: Opportunity;
  recommendation: CompressProfile;
  risks: DocumentRisk[];
  samplePage: number;
};

type CompressResult = {
  url: string;
  bytes: ArrayBuffer;
  fileName: string;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  savedPercent: number;
  pageCount: number;
  mode: CompressionMode;
  profile?: CompressProfile;
  grayscale: boolean;
  protectedReason?: string;
  tone: ResultTone;
  target?: {
    outcome: TargetOutcome;
    requestedBytes: number;
    attempts: TargetCompressionAttempt[];
    qualityOutlook: TargetQualityOutlook;
    textPagesPreserved: number;
  };
};

const LARGE_FILE_WARNING_BYTES = 80 * 1024 * 1024;
const MAX_RENDER_SCALE = 2.35;
const MIN_RENDER_SCALE = 0.75;

const resolutionOptions: Array<{ value: ResolutionPreset; label: string; dpi: number; helper: string }> = [
  { value: "dpi220", label: "Print quality", dpi: 220, helper: "Sharper output for detailed review." },
  { value: "dpi150", label: "Profile default", dpi: 150, helper: "Suitable for most office documents." },
  { value: "dpi96", label: "Compact", dpi: 96, helper: "Best for smaller files where high-resolution printing is not required." },
];

const qualityOptions: Array<{ value: ImageQuality; label: string; quality: number }> = [
  { value: "high", label: "Higher clarity", quality: 0.86 },
  { value: "balanced", label: "Profile default", quality: 0.74 },
  { value: "compact", label: "Smaller output", quality: 0.58 },
];

function sanitizePdfFileName(value: string, fallback = "lumeo-compressed") {
  const stem = sanitizeFileStem(value.replace(/\.pdf$/i, ""), fallback);
  return `${stem}.pdf`;
}

function sourceOutputName(name: string) {
  return sanitizePdfFileName(`${name.replace(/\.[^/.]+$/, "")}-compressed`, "lumeo-compressed");
}

function classifyPageSize(width: number, height: number): PageInfo["label"] {
  const portraitWidth = Math.min(width, height);
  const portraitHeight = Math.max(width, height);
  const close = (a: number, b: number) => Math.abs(a - b) <= 12;
  if (close(portraitWidth, 595.28) && close(portraitHeight, 841.89)) return "A4";
  if (close(portraitWidth, 612) && close(portraitHeight, 792)) return "Letter";
  return "Custom";
}

function pageSizeTypeFromPages(pages: PageInfo[]) {
  const sizes = new Set(pages.map((page) => `${Math.round(page.width)}x${Math.round(page.height)}`));
  const labels = new Set(pages.map((page) => page.label));
  if (sizes.size > 1) return "Mixed";
  return labels.values().next().value ?? "Custom";
}

function detectRisks(pdfText: string, pageCount: number, size: number): DocumentRisk[] {
  const risks: DocumentRisk[] = [];
  const has = (pattern: RegExp) => pattern.test(pdfText);

  if (has(/\/Sig\b|\/ByteRange\b/i)) {
    risks.push({
      title: "Digital signature detected",
      description: "Rewriting this PDF may invalidate existing signatures.",
    });
  }
  if (has(/\/AcroForm\b|\/XFA\b/i)) {
    risks.push({
      title: "Interactive form detected",
      description: "Compression may affect unsupported form features. Review the result before replacing the original.",
    });
  }
  if (has(/\/EmbeddedFiles\b|\/Filespec\b/i)) {
    risks.push({
      title: "Embedded attachments detected",
      description: "Attachments may not be preserved by this browser-first compression pass.",
    });
  }
  if (has(/PDF\/A|\/GTS_PDFA|pdfaid:/i)) {
    risks.push({
      title: "PDF/A marker detected",
      description: "Compression may affect archival conformance. Keep the original if PDF/A status matters.",
    });
  }
  if (has(/\/Encrypt\b/i)) {
    risks.push({
      title: "Encryption marker detected",
      description: "Password-protected or encrypted PDFs may not be supported.",
    });
  }
  if (pageCount > 100 || size > LARGE_FILE_WARNING_BYTES) {
    risks.push({
      title: "Large document",
      description: "Compression will use significant browser memory. Close unnecessary tabs and keep this page open until processing finishes.",
    });
  }

  return risks;
}

function applyGrayscale(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const gray = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
    data[index] = gray;
    data[index + 1] = gray;
    data[index + 2] = gray;
  }
  context.putImageData(image, 0, 0);
}

function downloadUrl(url: string, fileName: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function CompressIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8" fill="none">
      <path d="M8 5.5h10.5L23 10v16.5H8v-21Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.8" />
      <path d="M18.3 6v4.2h4.2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" />
      <path d="M13 14.5h6M13 18h4.2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
      <path d="m5.5 15.2 3 3 3-3M26.5 15.2l-3 3-3-3" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" />
    </svg>
  );
}

export default function CompressPdfTool() {
  const unifiedChrome = useUnifiedWorkspaceChrome();
  const { availability, track } = useAnalytics();
  const {
    continuationTarget,
    takeContinuation,
    reportDocumentHealth,
    requestWorkspaceAction,
  } = useWorkspaceDocument();
  const openedTrackedRef = useRef(false);
  const pdfJsDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const sessionRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const resultHeadingRef = useRef<HTMLParagraphElement | null>(null);
  const customTargetInputRef = useRef<HTMLInputElement | null>(null);
  const outputPreviewRequestRef = useRef(0);
  const compressionAbortRef = useRef<AbortController | null>(null);
  const [compressionProgress, setCompressionProgress] = useState(0);
  const [workerCompressionActive, setWorkerCompressionActive] = useState(false);

  const [analysis, setAnalysis] = useState<CompressAnalysis | null>(null);
  const [compressionMode, setCompressionMode] =
    useState<CompressionMode>("quality");
  const [profile, setProfile] = useState<CompressProfile>("balanced");
  const [targetPreset, setTargetPreset] = useState<TargetPreset>("400");
  const [customTargetValue, setCustomTargetValue] = useState("400");
  const [targetUnit, setTargetUnit] = useState<TargetUnit>("KB");
  const [expertMode, setExpertMode] = useState<ExpertMode>("profile");
  const [resolution, setResolution] = useState<ResolutionPreset>("dpi150");
  const [quality, setQuality] = useState<ImageQuality>("balanced");
  const [colour, setColour] = useState<ColourMode>("preserve");
  const [metadata, setMetadata] = useState<MetadataMode>("preserve");
  const [customDpi, setCustomDpi] = useState(150);
  const [customQuality, setCustomQuality] = useState(74);
  const [outputName, setOutputName] = useState("lumeo-compressed.pdf");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<CompressStage>("Ready");
  const [progressDetail, setProgressDetail] = useState("");
  const [cleanupMessage, setCleanupMessage] = useState("");
  const [previewIssue, setPreviewIssue] = useState("");
  const [blockingError, setBlockingError] = useState("");
  const [isCompressing, setIsCompressing] = useState(false);
  const [result, setResult] = useState<CompressResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [outputPreviewUrl, setOutputPreviewUrl] = useState("");
  const [workspaceDocument, setWorkspaceDocument] =
    useState<WorkspaceDocument | null>(null);
  const [workspaceBaseSession, setWorkspaceBaseSession] =
    useState<DocumentSession | null>(null);

  const selectedPlan = useMemo(() => {
    if (expertMode === "custom") {
      return {
        dpi: Math.max(72, Math.min(240, Math.round(customDpi))),
        quality: Math.max(0.35, Math.min(0.92, customQuality / 100)),
        qualityLabel: "balanced" as ImageQuality,
        colour,
        metadata,
      };
    }

    const base = profiles[profile];
    const resolutionDpi = resolutionOptions.find((item) => item.value === resolution)?.dpi ?? base.dpi;
    const qualityValue = qualityOptions.find((item) => item.value === quality)?.quality ?? base.quality;
    return {
      dpi: resolutionDpi,
      quality: qualityValue,
      qualityLabel: quality,
      colour,
      metadata,
    };
  }, [colour, customDpi, customQuality, expertMode, metadata, profile, quality, resolution]);

  // Real draft truth (Batch C2): settings touched from defaults, a
  // compression in flight, or a finished result not yet continued into
  // the workspace would all be lost by header/mobile navigation.
  const compressProfileBase = profiles[profile];
  const compressDraftState =
    isCompressing ||
    result ||
    compressionMode !== "quality" ||
    // The recommended profile is applied automatically on load, so the
    // untouched baseline is the recommendation, not a fixed default.
    profile !== (analysis?.recommendation ?? "balanced") ||
    targetPreset !== "400" ||
    customTargetValue !== "400" ||
    targetUnit !== "KB" ||
    expertMode !== "profile" ||
    resolution !==
      (compressProfileBase.dpi >= 180
        ? "dpi220"
        : compressProfileBase.dpi <= 100
          ? "dpi96"
          : "dpi150") ||
    quality !== compressProfileBase.qualityLabel ||
    colour !== compressProfileBase.colour ||
    metadata !== compressProfileBase.metadata ||
    customDpi !== compressProfileBase.dpi ||
    customQuality !== Math.round(compressProfileBase.quality * 100)
      ? "dirty"
      : "clean";
  const opportunityCopy = analysis?.intelligence.explanation ?? "";

  const profileLabel = profiles[profile].label;
  const outputFileName = sanitizePdfFileName(outputName);
  const displayStatus = blockingError ? "Needs attention" : error ? "Retry available" : status;
  const targetBytes = useMemo(() => {
    const numericValue =
      targetPreset === "custom"
        ? customTargetValue.trim()
          ? Number(customTargetValue)
          : Number.NaN
        : Number(targetPreset);
    return targetValueToBytes(
      numericValue,
      targetPreset === "custom" ? targetUnit : "KB",
    );
  }, [customTargetValue, targetPreset, targetUnit]);
  const targetError = useMemo(
    () =>
      compressionMode === "target" && analysis
        ? validateTargetBytes(targetBytes, analysis.size)
        : "",
    [analysis, compressionMode, targetBytes],
  );
  const targetOutlook = useMemo(
    () =>
      analysis
        ? qualityOutlookForTarget(analysis.size, targetBytes, analysis.pageCount)
        : "Good",
    [analysis, targetBytes],
  );
  const canCompress =
    Boolean(analysis) &&
    !isCompressing &&
    !blockingError &&
    (compressionMode === "quality" || !targetError);

  const clearPreview = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  }, [previewUrl]);

  const clearResult = useCallback(
    (message = "") => {
      if (result?.url) URL.revokeObjectURL(result.url);
      outputPreviewRequestRef.current += 1;
      setOutputPreviewUrl("");
      setResult(null);
      setCleanupMessage(message);
    },
    [result],
  );

  const cleanupTasks = useCallback(async () => {
    compressionAbortRef.current?.abort();
    try {
      renderTaskRef.current?.cancel();
    } catch {
      // Best-effort render cancellation.
    }
    renderTaskRef.current = null;
    const doc = pdfJsDocRef.current;
    pdfJsDocRef.current = null;
    if (doc) {
      try {
        await (doc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
      } catch {
        // PDF.js may already be cleaning itself up.
      }
    }
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
  }, []);

  // Each object URL has an independent lifecycle. In particular, changing
  // the comparison preview must never revoke the downloadable PDF URL.
  useEffect(() => {
    const resultUrl = result?.url;
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [result?.url]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (outputPreviewUrl) URL.revokeObjectURL(outputPreviewUrl);
    };
  }, [outputPreviewUrl]);

  useEffect(() => () => {
    void cleanupTasks();
  }, [cleanupTasks]);

  useEffect(() => {
    if (!shouldAttemptOnce({ availability, alreadyAccepted: openedTrackedRef.current })) return;
    const result = track({ eventName: "tool_opened", toolSlug: "compress" });
    if (result.accepted) {
      openedTrackedRef.current = true;
    }
  }, [availability, track]);

  useEffect(() => {
    if (result) {
      resultHeadingRef.current?.focus();
    }
  }, [result]);

  const resetSettings = useCallback((
    nextProfile: CompressProfile,
    preserveColour = false,
  ) => {
    const base = profiles[nextProfile];
    setProfile(nextProfile);
    setResolution(base.dpi >= 180 ? "dpi220" : base.dpi <= 100 ? "dpi96" : "dpi150");
    setQuality(base.qualityLabel);
    if (!preserveColour) setColour(base.colour);
    setMetadata(base.metadata);
    setExpertMode("profile");
    setCustomDpi(base.dpi);
    setCustomQuality(Math.round(base.quality * 100));
  }, []);

  function resetTool() {
    compressionAbortRef.current?.abort();
    setCompressionProgress(0);
    sessionRef.current += 1;
    clearResult();
    clearPreview();
    void cleanupTasks();
    setAnalysis(null);
    setWorkspaceDocument(null);
    setWorkspaceBaseSession(null);
    setCompressionMode("quality");
    setTargetPreset("400");
    setCustomTargetValue("400");
    setTargetUnit("KB");
    resetSettings("balanced");
    setOutputName("lumeo-compressed.pdf");
    setError("");
    setPreviewIssue("");
    setBlockingError("");
    setStatus("Ready");
    setProgressDetail("");
  }

  // Renders one representative page for the sidebar preview, then destroys
  // the pdfjs document -- it's only ever used for this single render.
  // handleCompress opens its own separate document for the actual
  // compression pass, so keeping this one alive afterward just holds a full
  // decoded PDF in memory for the rest of the session for no reason.
  const renderPreview = useCallback(async (
    doc: PDFDocumentProxy,
    pageNumber: number,
    currentSession: number,
  ) => {
    try {
      setPreviewIssue("");
      const page = await doc.getPage(pageNumber);
      if (currentSession !== sessionRef.current) return;
      const viewport = page.getViewport({ scale: 0.35 });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) return;
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const task = page.render({ canvas, canvasContext: context, viewport });
      renderTaskRef.current = task;
      await task.promise;
      renderTaskRef.current = null;
      if (currentSession !== sessionRef.current) return;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
      canvas.width = 0;
      canvas.height = 0;
      if (!blob || currentSession !== sessionRef.current) return;
      const url = URL.createObjectURL(blob);
      clearPreview();
      setPreviewUrl(url);
    } catch {
      setPreviewIssue("Preview could not be rendered. Compression can still be attempted.");
    } finally {
      if (currentSession === sessionRef.current && pdfJsDocRef.current === doc) {
        pdfJsDocRef.current = null;
      }
      try {
        await (doc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
      } catch {
        // PDF.js may already be cleaning itself up.
      }
    }
  }, [clearPreview]);

  const readPdfFile = useCallback(async (
    file: File,
    continuation?: {
      document: WorkspaceDocument;
      session: DocumentSession;
    },
  ) => {
    const nextSession = sessionRef.current + 1;
    sessionRef.current = nextSession;
    setError("");
    setPreviewIssue("");
    setBlockingError("");
    setCleanupMessage("");
    setProgressDetail("");
    setStatus("Analysing document");
    clearResult();
    clearPreview();
    await cleanupTasks();

    if (!isPdfNamedFile(file)) {
      setStatus("Ready");
      setError("Please add one PDF file.");
      return;
    }

    const sizeError = checkPdfFileSize(file);
    if (sizeError) {
      setStatus("Ready");
      setError(sizeError);
      return;
    }

    try {
      const bytes = await file.arrayBuffer();

      if (!hasPdfMagicBytes(bytes)) {
        setStatus("Ready");
        setError("This doesn't look like a valid PDF file.");
        return;
      }

      const sourcePdf = await PDFDocument.load(copyArrayBuffer(bytes));
      const pages = sourcePdf.getPages().map((page, index) => {
        const { width, height } = page.getSize();
        return {
          page: index + 1,
          width,
          height,
          orientation: width > height ? "Landscape" : "Portrait",
          label: classifyPageSize(width, height),
        } satisfies PageInfo;
      });

      const pdfText = new TextDecoder("latin1").decode(new Uint8Array(bytes).slice(0, Math.min(bytes.byteLength, 2_500_000)));
      const averageBytesPerPage = file.size / Math.max(1, sourcePdf.getPageCount());
      const samplePage = Math.max(1, Math.ceil(sourcePdf.getPageCount() / 2));

      const pdfJs = await loadPdfJsModule();
      const loadingTask = pdfJs.getDocument({
        data: new Uint8Array(copyArrayBuffer(bytes)),
        useWorkerFetch: false,
      });
      const pdfJsDoc = await loadingTask.promise;
      if (nextSession !== sessionRef.current) {
        await (pdfJsDoc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
        return;
      }
      pdfJsDocRef.current = pdfJsDoc;

      // Inspect the actual PDF object graph. Unlike matching raw PDF
      // bytes, this finds JPEG streams inside compressed object structures.
      // A maximum of three pages is sampled for selectable text; both
      // measurements stay entirely on the user's device.
      const sourcePages = sourcePdf.getPages();
      const uniqueJpegs = new Map<string, number>();
      let jpegPages = 0;
      for (const sourcePage of sourcePages) {
        const jpegs = findEmbeddedJpegs(sourcePage);
        if (jpegs.length > 0) jpegPages += 1;
        for (const jpeg of jpegs) {
          uniqueJpegs.set(jpeg.ref.toString(), jpeg.bytes.byteLength);
        }
      }
      let textPages = 0;
      let measuredSamples = 0;
      for (const pageNumber of compressionSamplePageNumbers(sourcePages.length)) {
        if (nextSession !== sessionRef.current) return;
        try {
          const sample = await pdfJsDoc.getPage(pageNumber);
          const extracted = await withPageTimeout(
            sample.getTextContent(), pageNumber, 15_000, "sample selectable text",
          );
          measuredSamples += 1;
          if (extracted.items.some((item) => "str" in item && item.str.trim().length > 0)) {
            textPages += 1;
          }
        } catch {
          // Unavailable text samples are unknown, not evidence of a scan.
          // An otherwise valid PDF must remain usable.
        }
      }
      const protectedStructure =
        sourcePages.some((page) => Boolean(page.node.Annots()?.size())) ||
        ["Outlines", "AcroForm", "Names", "AF", "Perms", "StructTreeRoot", "OutputIntents"].some(
          (key) => sourcePdf.catalog.has(PDFName.of(key)),
        );
      const intelligence = buildCompressionIntelligence({
        totalBytes: file.size,
        pageCount: sourcePages.length,
        plainJpegPages: jpegPages,
        plainJpegImageCount: uniqueJpegs.size,
        uniqueJpegBytes: [...uniqueJpegs.values()].reduce((sum, bytes) => sum + bytes, 0),
        sampledTextPages: textPages,
        sampledPages: measuredSamples,
        protectedStructure,
      });
      const estimatedImageHeavyRatio = intelligence.jpegPageShare;
      const opportunity = intelligence.opportunity;
      const recommendation = intelligence.recommendation;

      const nextAnalysis: CompressAnalysis = {
        name: file.name,
        size: file.size,
        pageCount: sourcePdf.getPageCount(),
        bytes,
        pageSizeType: pageSizeTypeFromPages(pages),
        pages,
        averageBytesPerPage,
        estimatedImageHeavyRatio,
        intelligence,
        opportunity,
        recommendation,
        risks: detectRisks(pdfText, sourcePdf.getPageCount(), file.size),
        samplePage,
      };

      const nextWorkspaceDocument =
        continuation?.document ??
        createStandaloneCompressWorkspaceDocument({
          fileName: file.name,
          byteLength: bytes.byteLength,
          pageCount: sourcePdf.getPageCount(),
        });
      setAnalysis(nextAnalysis);
      reportDocumentHealth(
        {
          imageHeavy: nextAnalysis.estimatedImageHeavyRatio >= 0.7,
        },
        nextWorkspaceDocument.id,
      );
      setWorkspaceDocument(nextWorkspaceDocument);
      setWorkspaceBaseSession(continuation?.session ?? null);
      resetSettings(recommendation);
      setOutputName(sourceOutputName(file.name));
      setStatus("Ready");
      setProgressDetail("Document profile ready.");
      void renderPreview(pdfJsDoc, samplePage, nextSession);
    } catch (readError) {
      const message =
        readError instanceof Error && /password|encrypt/i.test(readError.message)
          ? "This file appears to be password-protected or encrypted."
          : readError instanceof Error && /toHex|toBase64|getOrInsertComputed|withResolvers/i.test(readError.message)
            ? "This browser is missing a feature required by the PDF engine. Update your browser and try again."
            : "This file could not be read. It may be damaged or password-protected.";
      setStatus("Ready");
      setError(message);
      setBlockingError(message);
      setAnalysis(null);
    }
  }, [
    cleanupTasks,
    clearPreview,
    clearResult,
    renderPreview,
    reportDocumentHealth,
    resetSettings,
  ]);

  useEffect(() => {
    if (analysis || continuationTarget !== "optimize") return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const payload = takeContinuation("optimize");
      if (!payload || cancelled) return;
      void readPdfFile(payload.file, {
        document: payload.runtime.session.state.document,
        session: payload.runtime.session,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [analysis, continuationTarget, readPdfFile, takeContinuation]);

  // A comparison preview is created only after a usable PDF download exists.
  // Rendering is best effort and never blocks or invalidates compression.
  // URLs stay local to the browser and are revoked on result changes.
  async function renderOutputComparison(
    bytes: ArrayBuffer,
    pageNumber: number,
    currentSession: number,
    previewRequest: number,
  ) {
    let task: ReturnType<Awaited<ReturnType<typeof loadPdfJsModule>>["getDocument"]> | null = null;
    try {
      const pdfJs = await loadPdfJsModule();
      task = pdfJs.getDocument({
        data: new Uint8Array(copyArrayBuffer(bytes)),
        useWorkerFetch: false,
      });
      const pdfDocument = await task.promise;
      const page = await pdfDocument.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 0.35 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) return;
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const render = page.render({ canvas, canvasContext: context, viewport });
      await renderPageWithTimeout(render, pageNumber);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.82),
      );
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) return;
      if (currentSession !== sessionRef.current ||
          previewRequest !== outputPreviewRequestRef.current) return;
      setOutputPreviewUrl(URL.createObjectURL(blob));
    } catch {
      // A preview is optional: the validated downloaded PDF is still usable.
    } finally {
      try {
        await task?.destroy();
      } catch {
        // The task may already have been destroyed on navigation.
      }
    }
  }

  function handleFiles(files: FileList | File[]) {
    const file = Array.from(files)[0];
    if (!file) return;
    void readPdfFile(file);
  }

  async function copyMetadata(source: PDFDocument, output: PDFDocument) {
    try {
      output.setTitle(source.getTitle() || "Compressed PDF");
      const author = source.getAuthor();
      if (author) output.setAuthor(author);
      const subject = source.getSubject();
      if (subject) output.setSubject(subject);
      const keywords = source.getKeywords();
      if (keywords) {
        output.setKeywords(
          keywords
            .split(",")
            .map((keyword) => keyword.trim())
            .filter(Boolean),
        );
      }
    } catch {
      output.setTitle("Compressed PDF");
    }
  }

  // Copies one outline (bookmark) item's Title/Count and its own First/Next
  // chain of children -- deliberately NOT Dest or A (the entries that make a
  // bookmark navigate to a page on click). Using PDFObjectCopier's normal
  // full-object-graph copy for this was tried first and measured to create
  // a full, orphaned, uncompressed duplicate of whatever page a bookmark's
  // Dest pointed at for every single bookmark (proven with a real pdf-lib
  // test: PDFObjectCopier follows every ref it finds, including a page ref
  // sitting inside a Dest array, and that duplicate page isn't reachable
  // through the document's real page tree but still gets written into the
  // saved file by pdf-lib's writer, which serializes every registered
  // object regardless of reachability -- silently bloating the output for
  // every bookmarked page). Copying just the title/hierarchy avoids that
  // entirely, at the cost of bookmarks no longer jumping to a specific
  // page on click -- remapping Dest to the already-compressed copy of the
  // right page would need a source-page-ref -> output-page-ref map built
  // across the whole per-page loop, which is real, separate follow-up work,
  // not something to rush alongside this fix.
  function copyOutlineItem(sourceContext: PDFContext, output: PDFDocument, sourceItemDict: PDFDict): PDFRef {
    const newDict = output.context.obj({});
    const title = sourceItemDict.get(PDFName.of("Title"));
    if (title) newDict.set(PDFName.of("Title"), title.clone());
    const newRef = output.context.register(newDict);

    let previousChildRef: PDFRef | undefined;
    let firstChildRef: PDFRef | undefined;
    let sourceChildRef = sourceItemDict.get(PDFName.of("First"));
    let childCount = 0;

    while (sourceChildRef instanceof PDFRef) {
      const sourceChildDict = sourceContext.lookup(sourceChildRef, PDFDict);
      const copiedChildRef = copyOutlineItem(sourceContext, output, sourceChildDict);
      const copiedChildDict = output.context.lookup(copiedChildRef, PDFDict);
      copiedChildDict.set(PDFName.of("Parent"), newRef);
      childCount += 1;

      if (!firstChildRef) firstChildRef = copiedChildRef;
      if (previousChildRef) {
        const previousChildDict = output.context.lookup(previousChildRef, PDFDict);
        previousChildDict.set(PDFName.of("Next"), copiedChildRef);
        copiedChildDict.set(PDFName.of("Prev"), previousChildRef);
      }
      previousChildRef = copiedChildRef;
      sourceChildRef = sourceChildDict.get(PDFName.of("Next"));
    }

    if (firstChildRef) newDict.set(PDFName.of("First"), firstChildRef);
    if (previousChildRef) newDict.set(PDFName.of("Last"), previousChildRef);
    if (childCount > 0) newDict.set(PDFName.of("Count"), output.context.obj(childCount));

    return newRef;
  }

  // /Outlines (the bookmark panel) is a document-catalog entry, not part of
  // any page -- copyPages, which only copies pages, never carries it across.
  // Confirmed via a real pdf-lib test (tests/compression-document-structure
  // .test.ts) that this was silently dropping bookmarks on every compressed
  // PDF regardless of the text-preservation work above, since that's a
  // per-page decision and this is document-level.
  function copyOutline(source: PDFDocument, output: PDFDocument) {
    const outlinesRef = source.catalog.get(PDFName.of("Outlines"));
    if (!(outlinesRef instanceof PDFRef)) return;
    const sourceOutlineDict = source.context.lookup(outlinesRef, PDFDict);
    const copiedRootRef = copyOutlineItem(source.context, output, sourceOutlineDict);
    const copiedRootDict = output.context.lookup(copiedRootRef, PDFDict);
    copiedRootDict.set(PDFName.of("Type"), PDFName.of("Outlines"));
    output.catalog.set(PDFName.of("Outlines"), copiedRootRef);
  }

  // /AcroForm (interactive form fields) lives at the document catalog, not
  // on any single page -- copyPages already carries each field's widget
  // annotation across as part of the page's /Annots, but never registers
  // the catalog-level /AcroForm entry that makes a viewer recognize those
  // widgets as an actual fillable form. Without it a compressed form's
  // fields are still visually drawn but dead: not editable, values not
  // read. Confirmed with a real pdf-lib test: after copyPages, the widget
  // annotation is present on the copied page but output.catalog has no
  // /AcroForm at all and getForm().getFields() returns none.
  //
  // Walks the already-copied (non-rasterized) output pages' own /Annots for
  // Subtype /Widget entries and, for each, walks its /Parent chain up to
  // the true root field -- confirmed with a real pdf-lib test that a widget
  // does NOT necessarily carry /FT itself: a dotted field name like
  // "applicant.name" makes pdf-lib build a two-level /Parent hierarchy
  // (the widget's immediate parent has /FT, but is itself a child of a
  // grandparent that has no /Parent at all), and /AcroForm.Fields must list
  // only that true root, never an intermediate or the widget itself, or a
  // conforming viewer won't recognize the field. Rebuilds Fields from those
  // already-copied objects rather than attempting to remap refs from source
  // to output. Fields on rasterized pages are unavoidably lost --
  // rasterizing a page destroys any interactive widget by definition, the
  // same limitation the existing "Interactive form detected" risk banner
  // already discloses.
  function copyAcroForm(output: PDFDocument) {
    const rootRefs: PDFRef[] = [];
    const seenRoots = new Set<string>();

    for (const page of output.getPages()) {
      const annots = page.node.Annots();
      if (!annots) continue;
      for (let index = 0; index < annots.size(); index += 1) {
        const annotRef = annots.get(index);
        if (!(annotRef instanceof PDFRef)) continue;
        const annotDict = output.context.lookup(annotRef, PDFDict);
        const subtype = annotDict.get(PDFName.of("Subtype"));
        if (!(subtype instanceof PDFName) || subtype.asString() !== "/Widget") continue;

        let rootRef = annotRef;
        let rootDict = annotDict;
        while (rootDict.has(PDFName.of("Parent"))) {
          const parentRef = rootDict.get(PDFName.of("Parent"));
          if (!(parentRef instanceof PDFRef)) break;
          rootRef = parentRef;
          rootDict = output.context.lookup(parentRef, PDFDict);
        }

        const key = rootRef.toString();
        if (!seenRoots.has(key)) {
          seenRoots.add(key);
          rootRefs.push(rootRef);
        }
      }
    }
    if (rootRefs.length === 0) return;

    const newAcroForm = output.context.obj({
      Fields: rootRefs,
      // Without a copied /DR (font resources), a strict viewer can't
      // regenerate an appearance stream for a field that doesn't already
      // have one -- NeedAppearances asks it to try anyway, which is what
      // every field pdf-lib itself creates already relies on.
      NeedAppearances: true,
    });
    const newAcroFormRef = output.context.register(newAcroForm);
    output.catalog.set(PDFName.of("AcroForm"), newAcroFormRef);
  }

  // A page with real text can still carry heavy embedded photos (a scanned
  // signature, a letterhead logo, an invoice photo) -- copying it through
  // unchanged (as buildCompressedCandidate does for every text page)
  // preserves the text but leaves those images completely uncompressed.
  // This recompresses just the plain-JPEG images findEmbeddedJpegs finds
  // "safe" (see that module for exactly which images qualify), decoding
  // each through a canvas and re-encoding at the requested quality -- the
  // same decode/re-encode technique buildCompressedCandidate already uses
  // for whole-page rasterization, just scoped to one image at a time.
  // Swaps the page's XObject entry to the new image only if it's actually
  // smaller, and explicitly deletes the old stream from the context so its
  // bytes don't linger unreferenced in the saved file -- verified safe
  // against shared-image pages, since each page here comes from its own
  // independent copyPages() call and therefore never shares an image
  // object with any other page already added to `output`.
  async function recompressPageImages(page: PDFPage, output: PDFDocument, imageQuality: number, dpi: number, colourMode: ColourMode): Promise<void> {
    const jpegs = findEmbeddedJpegs(page);
    const processedReferences = new Set<string>();
    for (const { ref, bytes } of jpegs) {
      if (processedReferences.has(ref.toString())) continue;
      processedReferences.add(ref.toString());
      const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }));
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not decode an embedded image."));
          el.src = blobUrl;
        });

        const dimensions = planEmbeddedJpegResize(
          img.naturalWidth,
          img.naturalHeight,
          page.getWidth(),
          page.getHeight(),
          dpi,
        );
        if (!dimensions) continue; // keep excessively large images untouched
        const canvas = document.createElement("canvas");
        canvas.width = dimensions.width;
        canvas.height = dimensions.height;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) continue;
        context.drawImage(img, 0, 0, dimensions.width, dimensions.height);
        // Embedded photos on text-bearing pages must honor grayscale, too.
        if (colourMode === "grayscale") applyGrayscale(canvas);

        const recompressedBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", imageQuality),
        );
        canvas.width = 0;
        canvas.height = 0;
        if (!recompressedBlob) continue;

        const newBytes = new Uint8Array(await recompressedBlob.arrayBuffer());
        if (newBytes.byteLength >= bytes.byteLength && colourMode !== "grayscale") continue; // never grow normal compression

        const newImage = await output.embedJpg(newBytes);
        const resources = page.node.Resources();
        // Untyped lookup + instanceof, not lookupMaybe(key, Type): the typed
        // overload THROWS on a wrong-type entry and returns undefined only
        // for a missing one.
        //
        // The conversion has a trap. Previously the throw was swallowed by
        // the catch below, so the delete never ran. Simply letting this go
        // undefined would let `?.set` silently no-op and then still run
        // context.delete(ref) -- removing the original image while the
        // page's /XObject entry still names it, leaving a dangling
        // reference. That turns "could not compress an image" into a
        // corrupted document.
        //
        // Safe direction for compression is to SKIP: leaving an image
        // uncompressed costs bytes, dangling a ref costs the file. Never
        // delete a ref that could not be repointed.
        const xObjectsEntry = resources?.get(PDFName.of("XObject"));
        const xObjectsResolved = xObjectsEntry instanceof PDFRef ? page.node.context.lookup(xObjectsEntry) : xObjectsEntry;
        if (!(xObjectsResolved instanceof PDFDict)) continue;

        // Multiple resource aliases can refer to the same original JPEG.
        // Repoint all of them before deleting the old stream, avoiding
        // dangling references and corrupt output PDFs.
        for (const [resourceName, resourceRef] of xObjectsResolved.entries()) {
          if (resourceRef instanceof PDFRef && resourceRef.toString() === ref.toString()) {
            xObjectsResolved.set(resourceName, newImage.ref);
          }
        }
        page.node.context.delete(ref);
      } catch {
        // Best-effort: an image this pass can't safely decode/recompress is
        // left exactly as copyPages already placed it.
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  async function buildCompressedCandidate({
    processingDoc,
    sourcePdf,
    dpi,
    imageQuality,
    colourMode,
    metadataMode,
    currentSession,
    passLabel,
  }: {
    processingDoc: PDFDocumentProxy;
    sourcePdf: PDFDocument;
    dpi: number;
    imageQuality: number;
    colourMode: ColourMode;
    metadataMode: MetadataMode;
    currentSession: number;
    passLabel: string;
  }) {
    if (!analysis) throw new Error("Document analysis is unavailable.");
    const output = await PDFDocument.create();
    let textPagesPreserved = 0;
    if (metadataMode === "preserve") {
      await copyMetadata(sourcePdf, output);
    } else {
      output.setTitle("Compressed PDF");
      output.setCreator("Lumeo PDF Workspace");
    }
    // Bookmarks are document navigation structure, not the kind of
    // author/title metadata metadataMode is about stripping for privacy --
    // copied unconditionally.
    copyOutline(sourcePdf, output);

    for (let pageIndex = 1; pageIndex <= analysis.pageCount; pageIndex += 1) {
      if (currentSession !== sessionRef.current) {
        throw new DOMException("Compression cancelled.", "AbortError");
      }

      setStatus("Processing images");
      setProgressDetail(
        `${passLabel} · page ${pageIndex} of ${analysis.pageCount}`,
      );
      const page = await processingDoc.getPage(pageIndex);

      // Rasterizing a page that actually has real text permanently destroys
      // that text (it becomes an unselectable, unsearchable image) for a
      // compression benefit that isn't even real -- re-encoding vector text
      // as a JPEG typically doesn't shrink it, since there was no heavy
      // image data to recompress in the first place. Pages with genuine
      // extractable text are copied through unchanged (preserving all text,
      // fonts, and vector content); only pages without real text -- scans,
      // photos, image-only pages, which is what this rasterize path is
      // actually for -- go through the recompress-as-JPEG path below.
      const textContent = await page.getTextContent();
      const hasRealText = textContent.items.some(
        (item) => "str" in item && item.str.trim().length > 0,
      );
      const sourcePage = sourcePdf.getPage(pageIndex - 1);
      const annotations = sourcePage.node.Annots();
      // Image-only pages may still contain live links and form widgets.
      // Copy those pages rather than silently flattening their annotations.
      const hasInteractiveAnnotations = Boolean(annotations && annotations.size() > 0);
      // PDF.js text extraction alone cannot identify vector-only drawings.
      // A scanned page with just image paint operators may be rasterized,
      // but native paths, shadings, forms, and outlines must survive as
      // vectors, not be silently converted to a giant JPEG.
      let hasVectorArtwork = true; // conservative if inspection fails
      try {
        const operations = await withPageTimeout(
          page.getOperatorList(),
          pageIndex,
          20_000,
          "inspect page drawing operators",
        );
        const pdfJsOps = (await loadPdfJsModule()).OPS;
        const nativeVectorOperators = new Set([
          pdfJsOps.stroke,
          pdfJsOps.closeStroke,
          pdfJsOps.fill,
          pdfJsOps.eoFill,
          pdfJsOps.fillStroke,
          pdfJsOps.eoFillStroke,
          pdfJsOps.closeFillStroke,
          pdfJsOps.closeEOFillStroke,
          pdfJsOps.shadingFill,
          pdfJsOps.paintFormXObjectBegin,
        ]);
        hasVectorArtwork = operations.fnArray.some((op) => nativeVectorOperators.has(op));
      } catch {
        hasVectorArtwork = true;
      }
      const hasDocumentNavigation =
        sourcePdf.catalog.has(PDFName.of("Outlines")) ||
        sourcePdf.catalog.has(PDFName.of("AcroForm")) ||
        sourcePdf.catalog.has(PDFName.of("Names")) ||
        sourcePdf.catalog.has(PDFName.of("Perms"));
      if (hasRealText || hasInteractiveAnnotations || hasVectorArtwork || hasDocumentNavigation) {
        if (hasRealText) textPagesPreserved += 1;
        const [copiedPage] = await output.copyPages(sourcePdf, [pageIndex - 1]);
        output.addPage(copiedPage);
        await recompressPageImages(copiedPage, output, imageQuality, dpi, colourMode);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
        continue;
      }

      const baseViewport = page.getViewport({ scale: 1 });
      const requestedScale = Math.max(
        MIN_RENDER_SCALE,
        Math.min(MAX_RENDER_SCALE, dpi / 72),
      );
      const dimensionScale = Math.min(
        requestedScale,
        5200 / Math.max(baseViewport.width, baseViewport.height),
      );
      const viewport = page.getViewport({ scale: Math.max(0.25, dimensionScale) });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw new Error("Browser memory limitation while preparing this page.");
      }
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, canvas.width, canvas.height);

      const task = page.render({ canvas, canvasContext: context, viewport });
      renderTaskRef.current = task;
      await renderPageWithTimeout(task, pageIndex);
      renderTaskRef.current = null;
      if (colourMode === "grayscale") applyGrayscale(canvas);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", imageQuality),
      );
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) throw new Error("Compression failed while rebuilding a page.");
      const imageBytes = await blob.arrayBuffer();
      const image = await output.embedJpg(imageBytes);
      // baseViewport (scale 1, rotation-aware -- see above) already swaps
      // width/height for a 90/270-rotated page to match what was actually
      // rendered into the canvas. pageInfo.width/height come from pdf-lib's
      // getSize(), which reads the raw MediaBox and ignores /Rotate
      // entirely -- using those here would size the output page to the
      // page's *unrotated* dimensions while stretching the *rotated*
      // rendered image into them, visibly distorting every 90/270-rotated
      // page compressed through this rasterize path. Proven by tracing
      // pdfjs's own PageViewport (rotation swaps its width/height for
      // 90/270) against pdf-lib's getSize/getMediaBox (no rotation
      // adjustment at all).
      const outputPage = output.addPage([baseViewport.width, baseViewport.height]);
      outputPage.drawRectangle({
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
        color: rgb(1, 1, 1),
      });
      outputPage.drawImage(image, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });

      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    copyAcroForm(output);

    setStatus("Rebuilding document");
    setProgressDetail(`${passLabel} · rebuilding document`);
    const bytes = await output.save({ useObjectStreams: true });
    return { bytes, textPagesPreserved };
  }

  function reportSuccessfulCompression(startedAt: number, fileName: string, fileSize: number, pageCount: number) {
    track({
      eventName: "processing_succeeded",
      toolSlug: "compress",
      durationMs: performance.now() - startedAt,
      success: true,
    });
    recordRecentFile({
      tool: "compress",
      filename: fileName,
      fileSize,
      pageCount,
    });
  }

  function handleCompress() {
    // Compress-lossy honesty at apply time (Batch C2): confirms only
    // when compression bakes in earlier workspace edits or repeats;
    // a first standalone compress keeps this tool's own quality copy.
    requestWorkspaceAction({ kind: "apply", area: "optimize" }, () => {
      void runCompress();
    });
  }

  async function runCompress() {
    if (!analysis || isCompressing || blockingError) return;
    if (compressionMode === "target" && targetError) {
      setError(targetError);
      return;
    }
    setIsCompressing(true);
    setError("");
    setBlockingError("");
    setCleanupMessage("");
    clearResult();
    setStatus("Preparing compression plan");
    setProgressDetail("Preparing compression plan.");

    const startedAt = performance.now();
    track({ eventName: "processing_started", toolSlug: "compress" });

    const currentSession = sessionRef.current;
    let processingDoc: PDFDocumentProxy | null = null;
    try {
      // The default path uses the same native image/resource core as Merge
      // PDF. Advanced grayscale and metadata rewrite options retain their
      // existing explicit legacy behavior, pending worker parity.
      if (colour === "preserve" && metadata === "preserve" &&
          !analysis.risks.some((risk) => risk.title === "Digital signature detected")) {
        const controller = new AbortController();
        compressionAbortRef.current = controller;
        setWorkerCompressionActive(true);
        setCompressionProgress(0);
        const goal = compressionMode === "target" ? "target"
          : profile === "highQuality" ? "high-quality"
            : profile === "smaller" ? "maximum" : "recommended";
        const response = await compressPdfInBackground(
          analysis.bytes,
          goal,
          compressionMode === "target" ? targetBytes : undefined,
          controller.signal,
          (value, stage) => {
            if (controller.signal.aborted || currentSession !== sessionRef.current) return;
            setCompressionProgress(value);
            setStatus("Processing images");
            setProgressDetail(stage);
          },
          compressionMode === "quality" ? {
            dpi: selectedPlan.dpi,
            quality: selectedPlan.quality,
          } : undefined,
        );
        if (controller.signal.aborted || currentSession !== sessionRef.current) return;
        setStatus("Validating output");
        setProgressDetail("Validating the final PDF locally.");
        await validatePdfOutput(response.bytes, analysis.pageCount);
        if (controller.signal.aborted || currentSession !== sessionRef.current) return;
        const outputBuffer = response.bytes;
        const actualSize = outputBuffer.byteLength;
        const blob = new Blob([outputBuffer], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const savedBytes = analysis.size - actualSize;
        const savedPercent = analysis.size > 0 ? 100 * savedBytes / analysis.size : 0;
        const targetResult: CompressResult["target"] = compressionMode === "target"
          ? {
            outcome: response.achieved ? "achieved"
              : response.targetOutcome === "closest-safe" ? "closest-safe" : "not-beneficial",
            requestedBytes: targetBytes,
            attempts: (response.attempts ?? []).map((attempt, index) => ({
              pass: index + 1,
              dpi: attempt.dpi,
              imageQuality: attempt.quality,
              outputBytes: attempt.bytes,
            })),
            qualityOutlook: qualityOutlookForTarget(analysis.size, targetBytes, analysis.pageCount),
            textPagesPreserved: 0,
          } : undefined;
        setResult({
          url,
          bytes: outputBuffer,
          fileName: outputFileName,
          originalSize: analysis.size,
          compressedSize: actualSize,
          savedBytes,
          savedPercent,
          pageCount: analysis.pageCount,
          mode: compressionMode,
          profile: compressionMode === "quality" ? profile : undefined,
          grayscale: false,
          protectedReason: response.protectedReason,
          tone: savedPercent >= 5 ? "success" : "limited",
          target: targetResult,
        });
        if (actualSize < analysis.size && !response.protectedReason) {
          const requestId = ++outputPreviewRequestRef.current;
          void renderOutputComparison(outputBuffer, analysis.samplePage, currentSession, requestId);
        }
        setCompressionProgress(100);
        setStatus("Download ready");
        setProgressDetail(compressionMode === "target"
          ? response.achieved ? "Target achieved and verified." : "Best available result; target not guaranteed."
          : "Compression complete.");
        reportSuccessfulCompression(startedAt, outputFileName, actualSize, analysis.pageCount);
        return;
      }

      const pdfJs = await loadPdfJsModule();
      const loadingTask = pdfJs.getDocument({
        data: new Uint8Array(copyArrayBuffer(analysis.bytes)),
        useWorkerFetch: false,
      });
      processingDoc = await loadingTask.promise;
      if (currentSession !== sessionRef.current) return;

      const sourcePdf = await PDFDocument.load(copyArrayBuffer(analysis.bytes));
      let outputBytes: Uint8Array;
      let targetResult: CompressResult["target"];

      // Keep the original for document-wide features this browser engine
      // cannot yet preserve without loss. The old code silently broke
      // bookmark destinations and could invalidate signature proofs.
      const containsAnnotations = sourcePdf.getPages().some((page) => {
        const annots = page.node.Annots();
        return Boolean(annots && annots.size() > 0);
      });
      const originalOnlyReason =
        sourcePdf.catalog.has(PDFName.of("Perms")) ||
        analysis.risks.some((risk) => risk.title === "Digital signature detected")
          ? "A digital signature may be invalidated by rewriting this PDF."
          : containsAnnotations
            ? "This PDF contains interactive annotations or links whose behaviour must be preserved."
            : sourcePdf.catalog.has(PDFName.of("Outlines")) ||
              sourcePdf.catalog.has(PDFName.of("Names")) ||
              sourcePdf.catalog.has(PDFName.of("AF")) ||
              sourcePdf.catalog.has(PDFName.of("AcroForm")) ||
              sourcePdf.catalog.has(PDFName.of("StructTreeRoot")) ||
              sourcePdf.catalog.has(PDFName.of("OutputIntents")) ||
              analysis.risks.some((risk) => risk.title === "PDF/A marker detected")
            ? "This PDF has bookmarks, forms, tags, attachments, or archival requirements that need lossless preservation."
            : null;

      if (originalOnlyReason) {
        outputBytes = new Uint8Array(copyArrayBuffer(analysis.bytes));
        if (compressionMode === "target") {
          targetResult = {
            outcome: "not-beneficial",
            requestedBytes: targetBytes,
            attempts: [],
            qualityOutlook: qualityOutlookForTarget(analysis.size, targetBytes, analysis.pageCount),
            textPagesPreserved: 0,
          };
        }
      } else if (compressionMode === "target") {
        const request = createTargetCompressionRequest(
          targetBytes,
          colour === "grayscale",
        );
        const attempts: TargetCompressionAttempt[] = [];
        const outlook = qualityOutlookForTarget(
          analysis.size,
          request.targetBytes,
          analysis.pageCount,
        );
        let parameters = initialTargetParameters(
          analysis.size,
          request.targetBytes,
          analysis.pageCount,
        );
        let largestTooLargeStrength: number | null = null;
        let smallestSuccessfulStrength: number | null = null;
        let bestCandidate: Uint8Array | null = null;
        let bestCandidateBytes: number | null = null;
        let bestCandidateTextPagesPreserved = 0;
        let bestUnderTargetBytes: number | null = null;
        let smallestCandidateBytes = Number.POSITIVE_INFINITY;

        for (let pass = 1; pass <= MAX_TARGET_PASSES; pass += 1) {
          setProgressDetail(`Building pass ${pass} of ${MAX_TARGET_PASSES}`);
          const candidate = await buildCompressedCandidate({
            processingDoc,
            sourcePdf,
            dpi: parameters.dpi,
            imageQuality: parameters.imageQuality,
            colourMode: request.grayscale ? "grayscale" : "preserve",
            metadataMode: "preserve",
            currentSession,
            passLabel: `Building pass ${pass} of ${MAX_TARGET_PASSES}`,
          });
          const candidateBytes = candidate.bytes.byteLength;
          setProgressDetail(
            `Pass ${pass} of ${MAX_TARGET_PASSES} · ${formatFileSize(candidateBytes)} so far${
              candidateBytes <= request.targetBytes ? " · under target" : ""
            }`,
          );
          attempts.push({
            pass,
            dpi: parameters.dpi,
            imageQuality: parameters.imageQuality,
            outputBytes: candidateBytes,
          });
          smallestCandidateBytes = Math.min(
            smallestCandidateBytes,
            candidateBytes,
          );
          if (candidateBytes <= request.targetBytes) {
            bestUnderTargetBytes =
              bestUnderTargetBytes === null
                ? candidateBytes
                : Math.max(bestUnderTargetBytes, candidateBytes);
            smallestSuccessfulStrength =
              smallestSuccessfulStrength === null
                ? parameters.strength
                : Math.min(smallestSuccessfulStrength, parameters.strength);
          } else {
            largestTooLargeStrength =
              largestTooLargeStrength === null
                ? parameters.strength
                : Math.max(largestTooLargeStrength, parameters.strength);
          }

          if (
            chooseBetterTargetCandidate({
              currentBytes: bestCandidateBytes,
              candidateBytes,
              targetBytes: request.targetBytes,
            })
          ) {
            bestCandidate = candidate.bytes;
            bestCandidateBytes = candidateBytes;
            bestCandidateTextPagesPreserved = candidate.textPagesPreserved;
          }

          const closeEnough =
            candidateBytes <= request.targetBytes &&
            request.targetBytes - candidateBytes <= request.targetBytes * 0.04;
          if (closeEnough || (parameters.strength >= 0.995 && candidateBytes > request.targetBytes)) {
            break;
          }

          setProgressDetail("Refining target");
          const nextStrength = nextTargetStrength({
            currentStrength: parameters.strength,
            outputBytes: candidateBytes,
            targetBytes: request.targetBytes,
            largestTooLargeStrength,
            smallestSuccessfulStrength,
          });
          if (Math.abs(nextStrength - parameters.strength) < 0.01) break;
          const nextParameters = parametersForStrength(nextStrength);
          if (wasCompressionPassTried(attempts, nextParameters.dpi, nextParameters.imageQuality)) break;
          parameters = nextParameters;
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }

        if (!bestCandidate || bestCandidateBytes === null) {
          throw new Error("No compression candidate could be generated.");
        }
        outputBytes = bestCandidate;
        targetResult = {
          outcome: chooseTargetOutcome({
            targetBytes: request.targetBytes,
            originalBytes: analysis.size,
            bestUnderTargetBytes,
            smallestCandidateBytes,
          }),
          requestedBytes: request.targetBytes,
          attempts,
          qualityOutlook: outlook,
          textPagesPreserved: bestCandidateTextPagesPreserved,
        };
      } else {
        const candidate = await buildCompressedCandidate({
          processingDoc,
          sourcePdf,
          dpi: selectedPlan.dpi,
          imageQuality: selectedPlan.quality,
          colourMode: selectedPlan.colour,
          metadataMode: selectedPlan.metadata,
          currentSession,
          passLabel: "Processing document",
        });
        outputBytes = candidate.bytes;
      }

      // Recompression can legitimately grow the file (an already-optimized
      // scan, or a document where re-encoding overhead outweighs any
      // savings) -- neither mode above ever compares its candidate against
      // the original, so without this check the "compressed" download could
      // be larger than what the user started with. Never ship a result
      // bigger than the original: fall back to the source bytes verbatim.
      const usedOriginal = shouldFallbackToOriginal(outputBytes.byteLength, analysis.size);
      if (usedOriginal) {
        outputBytes = new Uint8Array(copyArrayBuffer(analysis.bytes));
        if (targetResult) {
          targetResult = { ...targetResult, outcome: "not-beneficial" };
        }
      }
      const outputBuffer = toArrayBuffer(outputBytes);

      setStatus("Validating output");
      setProgressDetail("Validating output.");
      await validatePdfOutput(outputBuffer, analysis.pageCount);

      setStatus("Finalising download");
      const blob = new Blob([outputBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const savedBytes = analysis.size - blob.size;
      const savedPercent = analysis.size > 0 ? (savedBytes / analysis.size) * 100 : 0;
      const tone: ResultTone = savedBytes < 0 ? "larger" : savedPercent < 5 ? "limited" : "success";
      setResult({
        url,
        bytes: outputBuffer,
        fileName: outputFileName,
        originalSize: analysis.size,
        compressedSize: blob.size,
        savedBytes,
        savedPercent,
        pageCount: analysis.pageCount,
        mode: compressionMode,
        profile: compressionMode === "quality" ? profile : undefined,
        grayscale: colour === "grayscale" && !usedOriginal,
        protectedReason: originalOnlyReason ?? undefined,
        tone,
        target: targetResult,
      });
      if (!usedOriginal && !originalOnlyReason) {
        const requestId = ++outputPreviewRequestRef.current;
        void renderOutputComparison(outputBuffer, analysis.samplePage, currentSession, requestId);
      }
      setStatus("Download ready");
      setProgressDetail(
        compressionMode === "target" ? "Target analysis complete." : "Compression complete.",
      );
      reportSuccessfulCompression(startedAt, outputFileName, blob.size, analysis.pageCount);
    } catch (compressError) {
      if (currentSession !== sessionRef.current) return;
      const message =
        compressError instanceof Error
          ? compressError.message
          : "Compression failed. Try a safer profile or a smaller PDF.";
      setError(
        compressionMode === "target"
          ? `Unable to process. ${message}`
          : message.includes("Document preview engine")
            ? "Compression engine could not start. Reanalyse the document or try again."
            : message,
      );
      setStatus("Ready");
      setProgressDetail("");
      track({
        eventName: "processing_failed",
        toolSlug: "compress",
        durationMs: performance.now() - startedAt,
        success: false,
        errorCode: "processing_error",
      });
    } finally {
      compressionAbortRef.current = null;
      setWorkerCompressionActive(false);
      if (processingDoc) {
        try {
          await (processingDoc as PDFDocumentProxy & { destroy?: () => Promise<void> | void }).destroy?.();
        } catch {
          // Processing document may already be destroyed after cancellation.
        }
      }
      setIsCompressing(false);
    }
  }

  const workspaceSession = useMemo(() => {
    if (!analysis || !result || !workspaceDocument) return null;
    return createCompressWorkspaceSession({
      document: workspaceDocument,
      baseSession: workspaceBaseSession,
      details: {
        mode: result.mode,
        profile: result.profile,
        originalBytes: result.originalSize,
        outputBytes: result.compressedSize,
      },
    });
  }, [analysis, result, workspaceBaseSession, workspaceDocument]);

  function handleDownload() {
    if (!result) return;
    track({ eventName: "download_started", toolSlug: "compress" });
    // Use the current sanitized output name, not the name captured at the
    // time compression finished. Renaming must never require re-encoding.
    downloadUrl(result.url, outputFileName);
    const timer = window.setTimeout(() => {
      clearResult("Temporary file cleared from this session.");
      setStatus("Ready");
    }, 900);
    timersRef.current.push(timer);
  }

  const uploadArea = (
    <>
      <div className="mx-auto w-full max-w-[1040px]">
        <L2UploadStage
          inputId="compress-pdf-upload"
          accept="application/pdf,.pdf"
          acceptedNote="PDF only · One file"
          multiple={false}
          icon={<CompressIcon />}
          buttonLabel="Select PDF"
          onFilesSelected={handleFiles}
        />
      </div>
    </>
  );

  if (!analysis) {
    return (
      <section className="l2-workspace grid gap-5 pb-4 lg:pb-0">
        <div className="aura-glass-regular mx-auto w-full max-w-[720px] rounded-[var(--radius-2xl)] p-2 shadow-[var(--v2-elevation-3)]">
          {uploadArea}
        </div>

        <L2PrivacyNote />

        {error ? (
          <div role="alert" className="mx-auto w-full max-w-[720px] rounded-[var(--radius-lg)] border border-[var(--text-danger)]/20 bg-[var(--text-danger)]/10 p-4 text-sm font-medium text-[var(--text-danger)]">
            {error}
          </div>
        ) : null}
      </section>
    );
  }

  if (isCompressing) {
    return (
      <section className="l2-workspace mx-auto grid w-full max-w-[720px] gap-5 pb-8">
        {workspaceDocument ? (
          <WorkspaceDocumentBinding
            area="optimize"
            fileName={analysis.name}
            bytes={analysis.bytes}
            pageCount={analysis.pageCount}
            document={workspaceDocument}
            draftState={compressDraftState}
          />
        ) : null}
        <L2WorkspaceHeader
          preserveUnderUnifiedHeader
          title="Compressing your PDF"
          description={`${analysis.name} · ${formatFileSize(analysis.size)} · ${analysis.pageCount} page${analysis.pageCount === 1 ? "" : "s"}`}
        />
        <div role="status" aria-live="polite" className="aura-glass-regular rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] p-6 shadow-[var(--v2-elevation-3)] sm:p-10">
          <div className="mx-auto flex max-w-md flex-col gap-5 text-center">
            <div aria-hidden="true" className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[var(--atelier-surface-2)] text-[var(--lumeo-gold)]">
              <CompressIcon />
            </div>
            <div>
              <h2 className="font-serif text-xl font-semibold text-[var(--text-primary)]">
                Optimising your document
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                {progressDetail || "Preparing your document locally"}
              </p>
            </div>
            <progress
              aria-label="PDF compression progress"
              value={workerCompressionActive ? compressionProgress : undefined}
              max={100}
              className="h-2.5 w-full accent-[var(--lumeo-gold)]"
            />
            {workerCompressionActive ? (
              <button
                type="button"
                onClick={() => compressionAbortRef.current?.abort()}
                className="mx-auto inline-flex h-11 min-w-32 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-5 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--lumeo-gold)]"
              >
                Cancel
              </button>
            ) : null}
            <p className="text-xs leading-5 text-[var(--text-muted)]">
              Processing stays in this browser. Keep this tab open until the PDF is ready.
            </p>
          </div>
        </div>
        <L2PrivacyNote />
      </section>
    );
  }

  return (
    <section className="l2-workspace-deep grid gap-4 pb-28 lg:pb-6">
      {workspaceDocument ? (
        <WorkspaceDocumentBinding
          area="optimize"
          fileName={analysis.name}
          bytes={analysis.bytes}
          pageCount={analysis.pageCount}
          document={workspaceDocument}
          draftState={compressDraftState}
        />
      ) : null}

      <L2WorkspaceHeader
        title="Compress PDF"
        description={`${analysis.pageCount} page${analysis.pageCount === 1 ? "" : "s"} · ${formatFileSize(analysis.size)} · ${analysis.pageSizeType}`}
      />

      <L2WorkspaceToolbar>
        <L2ToolbarButton onClick={resetTool}>Start new</L2ToolbarButton>
        {!unifiedChrome ? (
          <span className="ml-auto text-xs font-bold text-[var(--text-subtle)]">{analysis.name}</span>
        ) : null}
      </L2WorkspaceToolbar>

      <L2WorkspaceGrid
        main={
          <L2WorkspacePanel>
            <L2PanelLabel title="Document profile" description="Estimated local analysis." />

            <div className="mt-3 rounded-lg border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/74 px-3 py-2">
              <L2FileCard
                name={analysis.name}
                meta={`${analysis.pageCount} page${analysis.pageCount === 1 ? "" : "s"} · ${formatFileSize(analysis.size)} · ${analysis.pageSizeType}`}
                icon={<FileIcon />}
                action={<AuraStatus tone="success" label={displayStatus} />}
              />
            </div>

            <div className="mt-3 grid gap-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/60 p-3 md:grid-cols-[1fr_auto] md:items-center">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {analysis.intelligence.kind === "mixed" ? "Mixed text and images" : analysis.intelligence.kind === "scanned" ? "JPEG-based scanned document" : analysis.intelligence.kind === "text" ? "Primarily selectable text" : "Document content analysed"}
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/48">
                  Compression opportunity: {analysis.opportunity} · Recommended: {profiles[analysis.recommendation].label}
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/38">
                  {opportunityCopy}
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                  {analysis.intelligence.evidence}. Other image formats may not be counted; savings are not guaranteed.
                </p>
              </div>
              {previewUrl ? (
                <div className="hidden h-24 w-20 overflow-hidden rounded-lg border border-[var(--text-primary)]/12 bg-[var(--text-primary)]/[0.04] md:block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewUrl} alt={`Representative preview of page ${analysis.samplePage}`} className="h-full w-full object-contain" />
                </div>
              ) : null}
            </div>

            {result ? (
              <section aria-label="Before and after compression comparison" className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--atelier-surface-2)]/60 p-3">
                <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">Before and after</h2>
                <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                  The same representative page {analysis.samplePage} from both PDFs. Previews are rendered on this device; the downloaded PDF is the authoritative output.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <figure className="min-w-0">
                    <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-white">
                      {previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={previewUrl} alt="Original PDF page preview" className="h-full w-full object-contain" />
                      ) : <p className="p-2 text-center text-xs text-slate-600">Original preview unavailable</p>}
                    </div>
                    <figcaption className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                      Original · {formatFileSize(result.originalSize)}
                    </figcaption>
                  </figure>
                  <figure className="min-w-0">
                    <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-white">
                      {outputPreviewUrl || (result.compressedSize === result.originalSize && previewUrl) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={outputPreviewUrl || previewUrl} alt="Result PDF page preview" className="h-full w-full object-contain" />
                      ) : <p role="status" className="p-2 text-center text-xs text-slate-600">Result preview unavailable or still rendering</p>}
                    </div>
                    <figcaption className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                      Result · {formatFileSize(result.compressedSize)}
                    </figcaption>
                  </figure>
                </div>
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  {result.protectedReason
                    ? "Original PDF returned unchanged to preserve document features."
                    : "Check fine print and images at full zoom after downloading. Compression may reduce photo detail."}
                </p>
              </section>
            ) : null}

            <div className="mt-3 hidden gap-3 md:grid md:grid-cols-3">
              <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/64 p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--lumeo-gold)]">Compression opportunity</p>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{analysis.opportunity}</p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/42">{opportunityCopy}</p>
              </div>
              <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/64 p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--lumeo-gold)]">Pages with safe JPEG resources</p>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{Math.round(analysis.estimatedImageHeavyRatio * 100)}%</p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/42">Measured from JPEG objects in this PDF, not all image formats.</p>
              </div>
              <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/64 p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--lumeo-gold)]">Recommended for this document</p>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{profiles[analysis.recommendation].label}</p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/42">{analysis.intelligence.explanation}</p>
              </div>
            </div>

            <div className="mt-3 hidden min-h-0 gap-3 lg:grid lg:grid-cols-[0.8fr_1.2fr]">
              <div className="min-h-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--atelier-surface-2)]/62 p-3">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--lumeo-gold)]">Quality preview</p>
                <p className="mt-1 text-xs text-[var(--text-primary)]/40">Representative original preview · Page {analysis.samplePage}</p>
                <div className="mt-3 flex h-64 items-center justify-center overflow-hidden rounded-lg border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.04] lg:h-full lg:min-h-[16rem]">
                  {previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt={`Representative preview of page ${analysis.samplePage}`} className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--text-primary)]/28">Preview</span>
                  )}
                </div>
              </div>
              <div className="no-scrollbar min-h-0 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--atelier-surface-2)]/62 p-3">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--lumeo-gold)]">Risk notes</p>
                <div className="mt-3 space-y-2">
                  <div className="rounded-lg border border-[var(--lumeo-gold)]/18 bg-[var(--lumeo-gold)]/8 p-3 text-xs leading-5 text-[var(--text-primary)]/74">
                    Selectable text and vector content are retained where safe. Signed, interactive, or archival PDFs may be returned unchanged to protect document features.
                  </div>
                  {analysis.opportunity === "Low" ? (
                    <div className="rounded-lg border border-[var(--lumeo-gold)]/18 bg-[var(--lumeo-gold)]/8 p-3 text-xs leading-5 text-[var(--text-primary)]/74">
                      This PDF already appears well optimised. Strong compression may reduce image clarity without producing meaningful savings.
                    </div>
                  ) : null}
                  {analysis.risks.length ? (
                    analysis.risks.map((risk) => (
                      <div key={risk.title} className="rounded-lg border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.035] p-3">
                        <p className="text-sm font-bold text-[var(--text-primary)]">{risk.title}</p>
                        <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/46">{risk.description}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm leading-6 text-[var(--text-primary)]/46">No specific form, signature, attachment, PDF/A, or large-file risk markers were detected in the sampled local analysis.</p>
                  )}
                </div>
              </div>
            </div>
          </L2WorkspacePanel>
        }
        inspector={
          <L2WorkspaceInspector title="Compression settings" description="Choose a quality profile or target size, then compress locally.">
            <div className={result ? "hidden" : "mt-3 border-b border-[var(--text-primary)]/10 pb-3"}>
              <AuraSegmentedControl
                label="Compression mode"
                options={[
                  { value: "quality", label: "Quality mode" },
                  { value: "target", label: "Target size" },
                ]}
                value={compressionMode}
                onChange={(value) => {
                  setCompressionMode(value as CompressionMode);
                  setError("");
                  clearResult();
                }}
              />

              {compressionMode === "quality" ? (
                <div className="mt-3 grid gap-2">
                  {(Object.keys(profiles) as CompressProfile[]).map((item) => (
                    <AuraOptionCard
                      key={item}
                      label={profiles[item].label}
                      description={profiles[item].description}
                      selected={profile === item}
                      recommended={analysis.recommendation === item}
                      onClick={() => {
                        resetSettings(item, true);
                        clearResult();
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    Target Size Studio
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[var(--text-primary)]/44">
                    Set the maximum size you need. Lumeo adapts resolution and
                    image quality while protecting readability.
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {[
                      ["50", "Under 50 KB"],
                      ["100", "Under 100 KB"],
                      ["200", "Under 200 KB"],
                      ["400", "Under 400 KB"],
                      ["500", "Under 500 KB"],
                      ["1024", "Under 1 MB"],
                      ["2048", "Under 2 MB"],
                      ["custom", "Custom target"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={targetPreset === value}
                        onClick={() => {
                          setTargetPreset(value as TargetPreset);
                          setError("");
                          clearResult();
                        }}
                        className={`min-h-11 rounded-lg border px-2 text-xs font-bold transition motion-reduce:transition-none ${
                          targetPreset === value
                            ? "border-[var(--border-selected)] bg-[var(--surface-selected)] text-[var(--text-primary)]"
                            : "border-[var(--text-primary)]/9 text-[var(--text-primary)]/48 hover:border-[var(--border-selected)]"
                        }`}
                      >
                        {targetPreset === value ? "✓ " : ""}
                        {label}
                      </button>
                    ))}
                  </div>
                  {targetPreset === "custom" ? (
                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                      <label className="text-xs font-semibold text-[var(--text-primary)]/62">
                        Target size
                        <input
                          ref={customTargetInputRef}
                          type="number"
                          inputMode="decimal"
                          min={targetUnit === "KB" ? 20 : 0.02}
                          step={targetUnit === "KB" ? 10 : 0.1}
                          value={customTargetValue}
                          onChange={(event) => {
                            setCustomTargetValue(event.target.value);
                            setError("");
                            clearResult();
                          }}
                          className="mt-1.5 h-11 w-full rounded-lg border border-[var(--text-primary)]/12 bg-[var(--text-primary)]/[0.035] px-3 text-base text-[var(--text-primary)] outline-none focus:border-[var(--lumeo-gold)]/45"
                        />
                      </label>
                      <label className="text-xs font-semibold text-[var(--text-primary)]/62">
                        Unit
                        <select
                          value={targetUnit}
                          onChange={(event) => {
                            setTargetUnit(event.target.value as TargetUnit);
                            setError("");
                            clearResult();
                          }}
                          className="mt-1.5 h-11 w-full rounded-lg border border-[var(--text-primary)]/12 bg-[var(--atelier-surface-3)] px-2 text-sm font-bold text-[var(--text-primary)] outline-none focus:border-[var(--lumeo-gold)]/45"
                        >
                          <option value="KB">KB</option>
                          <option value="MB">MB</option>
                        </select>
                      </label>
                    </div>
                  ) : null}
                  <div aria-live="polite" className="mt-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/68 p-3">
                    {targetError ? (
                      <p role="alert" className="text-xs font-semibold text-[var(--text-danger)]">
                        {targetError}
                      </p>
                    ) : (
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <div><dt className="text-[var(--text-primary)]/38">Original</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">{formatFileSize(analysis.size)}</dd></div>
                        <div><dt className="text-[var(--text-primary)]/38">Target</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">Under {formatFileSize(targetBytes)}</dd></div>
                        <div><dt className="text-[var(--text-primary)]/38">Reduction needed</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">{requiredReductionPercent(analysis.size, targetBytes).toFixed(0)}%</dd></div>
                        <div><dt className="text-[var(--text-primary)]/38">Pages</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">{analysis.pageCount}</dd></div>
                        <div><dt className="text-[var(--text-primary)]/38">Quality outlook</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">{targetOutlook}</dd></div>
                        <div><dt className="text-[var(--text-primary)]/38">Method</dt><dd className="mt-0.5 font-bold text-[var(--text-primary)]">Adaptive multi-pass</dd></div>
                      </dl>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                aria-pressed={colour === "grayscale"}
                onClick={() => {
                  setColour((current) => current === "grayscale" ? "preserve" : "grayscale");
                  clearResult();
                }}
                className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-[var(--text-primary)]/10 px-3 text-left text-xs font-semibold text-[var(--text-primary)]/58 transition hover:border-[var(--lumeo-gold)]/28 motion-reduce:transition-none"
              >
                <span>Grayscale</span>
                <span className={colour === "grayscale" ? "text-[var(--lumeo-mint-subtle)]" : "text-[var(--text-primary)]/34"}>
                  {colour === "grayscale" ? "On" : "Off"}
                </span>
              </button>
            </div>

            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto py-3">
              {compressionMode === "quality" ? (
                <L2AdvancedDisclosure title="Advanced options">
                  <div className="space-y-4 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/62 p-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--lumeo-gold)]">Image resolution</p>
                      <div className="mt-2 grid gap-2">
                        {resolutionOptions.map((item) => (
                          <AuraOptionCard
                            key={item.value}
                            label={item.label}
                            description={item.helper}
                            selected={resolution === item.value}
                            onClick={() => { setResolution(item.value); clearResult(); }}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <AuraSegmentedControl
                        label="Image quality"
                        options={qualityOptions.map((item) => ({ value: item.value, label: item.label }))}
                        value={quality}
                        onChange={(value) => { setQuality(value as ImageQuality); clearResult(); }}
                      />
                    </div>
                  </div>
                </L2AdvancedDisclosure>
              ) : null}

              {compressionMode === "quality" ? (
                <div className="mt-3">
                  <L2AdvancedDisclosure title="Document and output details">
                    <div className="space-y-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/62 p-3">
                      <label className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]/68">
                        <input type="checkbox" checked={expertMode === "custom"} onChange={(event) => setExpertMode(event.target.checked ? "custom" : "profile")} />
                        Use custom DPI and quality
                      </label>
                      <label className="block text-xs font-bold uppercase tracking-[0.14em] text-[var(--lumeo-gold)]">
                        Custom DPI
                        <input type="number" min={72} max={240} value={customDpi} onChange={(event) => { setCustomDpi(Number(event.target.value)); clearResult(); }} className="mt-2 h-10 w-full rounded-lg border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.035] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--lumeo-gold)]/45" />
                      </label>
                      <label className="block text-xs font-bold uppercase tracking-[0.14em] text-[var(--lumeo-gold)]">
                        Custom quality
                        <input type="number" min={35} max={92} value={customQuality} onChange={(event) => { setCustomQuality(Number(event.target.value)); clearResult(); }} className="mt-2 h-10 w-full rounded-lg border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.035] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--lumeo-gold)]/45" />
                      </label>
                    </div>
                    <div className="mt-4 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--atelier-surface-2)]/66 p-3">
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--lumeo-gold)]">Compression &amp; output summary</p>
                      <ul className="mt-2 space-y-1.5 text-xs text-[var(--text-primary)]/50">
                        <li>Images: {selectedPlan.dpi} DPI · {Math.round(selectedPlan.quality * 100)}% quality · {selectedPlan.colour === "grayscale" ? "grayscale" : "colour preserved"}</li>
                        <li>Selectable text and vector content are kept where safe; interactive documents may remain unchanged</li>
                        <li>Output: 1 compressed PDF · {profileLabel} profile · original page order preserved</li>
                        <li>Verified: page count and output filename checked after generation</li>
                      </ul>
                    </div>
                  </L2AdvancedDisclosure>
                </div>
              ) : null}

              <div className="mt-4">
                <label className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-primary)]/42">
                  Output file name
                  <input value={outputName} onChange={(event) => setOutputName(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.035] px-3 text-sm font-semibold normal-case tracking-normal text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-primary)]/25 focus:border-[var(--lumeo-gold)]/45" />
                </label>
                {result ? (
                  <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                    Download as {outputFileName}. Renaming does not rerun compression.
                  </p>
                ) : null}
              </div>

              {error ? <div role="alert" className="mt-4 rounded-xl border border-[var(--text-danger)]/20 bg-[var(--text-danger)]/10 px-3 py-2 text-sm text-[var(--text-danger)]">{error}</div> : null}
              {previewIssue ? <div className="mt-4 rounded-xl border border-[var(--lumeo-gold)]/18 bg-[var(--lumeo-gold)]/8 px-3 py-2 text-xs text-[var(--text-primary)]/70">{previewIssue}</div> : null}
              {cleanupMessage ? <div className="mt-4 rounded-xl border border-[rgb(var(--emerald-rgb)/0.36)] bg-[var(--surface-success)] px-3 py-2 text-sm text-[var(--text-success)]">{cleanupMessage}</div> : null}
              {progressDetail ? <div aria-live="polite" className="mt-4 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--text-primary)]/[0.035] px-3 py-2 text-xs text-[var(--text-primary)]/48">{progressDetail}</div> : null}

            <div className={result ? "mt-3" : "mt-3 border-t border-[var(--text-primary)]/10 pt-3"}>
              {result ? (
                <div className={`aura-success-reveal rounded-xl border p-4 ${result.target ? result.target.outcome === "achieved" ? "border-[rgb(var(--emerald-rgb)/0.36)] bg-[var(--surface-success)]" : result.target.outcome === "closest-safe" ? "border-[var(--border-subtle)] bg-[var(--surface-elevated)]" : "border-[var(--text-danger)]/20 bg-[var(--text-danger)]/10" : result.tone === "success" ? "border-[rgb(var(--emerald-rgb)/0.36)] bg-[var(--surface-success)]" : result.tone === "limited" ? "border-[var(--border-subtle)] bg-[var(--surface-elevated)]" : "border-[var(--text-danger)]/20 bg-[var(--text-danger)]/10"}`}>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--lumeo-gold)]">
                    Size Outcome
                  </p>
                  <p ref={resultHeadingRef} tabIndex={-1} className="text-lg font-bold text-[var(--text-primary)] outline-none">
                    {result.mode === "target"
                      ? result.protectedReason
                        ? "Original preserved for document safety"
                        : result.target?.outcome === "achieved"
                        ? "Target achieved"
                        : result.target?.outcome === "closest-safe"
                          ? "Closest safe result"
                          : result.target?.outcome === "not-beneficial"
                            ? "Compression not beneficial"
                            : "Unable to process"
                      : result.protectedReason
                        ? "Original preserved for document safety"
                        : result.tone === "success"
                        ? "Compression complete"
                        : result.tone === "limited"
                          ? "Compression completed with limited reduction"
                          : "The compressed result is larger than the original"}
                  </p>
                  <div className="mt-4 grid gap-2 text-sm text-[var(--text-primary)]/58">
                    {result.protectedReason ? <p role="status">Original file kept unchanged: {result.protectedReason} No size reduction is claimed.</p> : null}
                    {result.target ? <p>Requested: Under {formatFileSize(result.target.requestedBytes)}</p> : null}
                    <p>Original: {formatFileSize(result.originalSize)}</p>
                    <p>{result.target?.outcome === "closest-safe" ? "Safest result" : "Result"}: {formatFileSize(result.compressedSize)}</p>
                    <p>
                      {result.savedBytes >= 0 ? "Saved" : "Increase"}: {formatFileSize(Math.abs(result.savedBytes))} · {Math.abs(result.savedPercent).toFixed(1)}%
                    </p>
                    <p>Pages: {result.pageCount}</p>
                    {result.mode === "quality" && result.profile ? <p>Profile: {profiles[result.profile].label}</p> : null}
                    {result.target ? <p>Passes: {result.target.attempts.length}</p> : null}
                    {result.target?.attempts.length ? (
                      <details className="rounded-lg border border-[var(--border-hairline)] p-2">
                        <summary className="cursor-pointer text-xs font-semibold text-[var(--text-primary)]">
                          Review individual compression passes
                        </summary>
                        <ol className="mt-2 space-y-1 text-xs">
                          {result.target.attempts.map((attempt) => (
                            <li key={attempt.pass}>
                              Pass {attempt.pass}: {attempt.dpi} DPI · {Math.round(attempt.imageQuality * 100)}% image quality · {formatFileSize(attempt.outputBytes)}
                            </li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                    {result.target ? <p>Quality: {result.target.qualityOutlook}</p> : null}
                    {result.target && result.target.textPagesPreserved > 0 && result.target.outcome !== "achieved" ? (
                      <p>
                        {result.target.textPagesPreserved} page{result.target.textPagesPreserved === 1 ? "" : "s"} with
                        real text {result.target.textPagesPreserved === 1 ? "was" : "were"} kept as-is instead of
                        being rasterized. Embedded JPEGs on those pages were still eligible for compression,
                        but the available safe passes did not reach the target.
                      </p>
                    ) : null}
                    <p>Photo/image grayscale: {result.grayscale ? "Requested" : "Off"} · Vector content may retain colours.</p>
                    {result.target?.outcome === "closest-safe" ? <p className="text-[var(--text-primary)]/70">Available safe browser passes did not reach this target. Image formats and document complexity can limit reduction.</p> : null}
                    {result.tone === "larger" ? <p className="font-semibold text-[var(--text-danger)]">Recommendation: keep original.</p> : null}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-primary)]/42">
                  Ready to compress · {compressionMode === "target" ? `Under ${formatFileSize(targetBytes)}` : profileLabel}
                </p>
              )}
            </div>
            </div>
          </L2WorkspaceInspector>
        }
      />

      <ToolActionBar>
        {result ? (
          <>
            <button type="button" onClick={() => { clearResult(); setStatus("Ready"); setProgressDetail(""); setError(""); }} className="inline-flex h-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--text-primary)]/12 px-5 text-sm font-bold text-[var(--text-primary)]/62 transition hover:border-[var(--lumeo-gold)]/30 hover:text-[var(--text-primary)]">
              Compress again
            </button>
            {result.mode === "target" ? (
              <button type="button" onClick={() => { clearResult(); setStatus("Ready"); setProgressDetail(""); setError(""); window.setTimeout(() => customTargetInputRef.current?.focus(), 0); }} className="inline-flex h-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--text-primary)]/12 px-5 text-sm font-bold text-[var(--text-primary)]/62 transition hover:border-[var(--lumeo-gold)]/30 hover:text-[var(--text-primary)]">
                Change target
              </button>
            ) : null}
            <button type="button" onClick={resetTool} className="inline-flex h-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--text-primary)]/12 px-5 text-sm font-bold text-[var(--text-primary)]/62 transition hover:border-[var(--lumeo-gold)]/30 hover:text-[var(--text-primary)]">
              Clear and start new
            </button>
            <button type="button" onClick={handleDownload} className="lumeo-primary-action inline-flex h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--emerald-600)] px-5 text-sm font-bold text-[var(--text-on-accent)] shadow-[var(--shadow-success)] transition hover:-translate-y-0.5 hover:bg-[var(--emerald-500)] active:scale-[0.98] sm:w-auto">
              {result.protectedReason ? "Download unchanged original PDF" : "Download compressed PDF"}
            </button>
          </>
        ) : isCompressing ? (
          <div className="flex w-full items-center gap-3">
            <div className="min-w-0 flex-1" role="status" aria-live="polite">
              <p className="truncate text-xs font-semibold text-[var(--text-secondary)]">
                {progressDetail || "Optimising in your browser"}
              </p>
              <progress aria-label="PDF compression progress" value={compressionProgress} max={100}
                className="mt-1 h-2 w-full accent-[var(--lumeo-gold)]" />
            </div>
            {workerCompressionActive ? (
              <button type="button" onClick={() => compressionAbortRef.current?.abort()}
                className="inline-flex h-11 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-5 text-sm font-bold text-[var(--text-primary)]">
                Cancel
              </button>
            ) : null}
          </div>
        ) : (
          <button type="button" disabled={!canCompress} onClick={handleCompress} className="lumeo-primary-action inline-flex h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--emerald-600)] px-5 text-sm font-bold text-[var(--text-on-accent)] shadow-[var(--shadow-success)] transition hover:-translate-y-0.5 hover:bg-[var(--emerald-500)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 sm:w-auto">
            {error ? "Retry compression" : "Compress PDF"}
          </button>
        )}
      </ToolActionBar>

      {result && workspaceSession ? (
        <ContinueWithPdf
          sourceArea="optimize"
          fileName={outputFileName}
          bytes={result.bytes}
          pageCount={result.pageCount}
          session={workspaceSession}
        />
      ) : null}

      <L2PrivacyNote />
    </section>
  );
}
