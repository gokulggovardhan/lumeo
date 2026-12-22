// lib/tools/catalog.ts
//
// Source of truth for the dual-named Lumeo tool model: a small set of deep
// tools, each bundling many actions. The Lumeo name leads in the UI; the plain
// function + literal route/slug sit beneath it for search and SEO.
//
// `processing` is the privacy contract, not decoration: document processing
// is on-browser only (no external document-processing server). Every tool
// must say "browser"; "server"/"hybrid" exist in the type only so a future
// genuinely different model would be an explicit, reviewed change — the
// catalog-truth guard test fails if either is used. Downloading same-origin
// runtime assets (PDF.js, Tesseract, LibreOffice WASM) is not document
// processing and does not change this label.
//
// `route` on an action is set only where a real, working page exists today. New
// actions ship by flipping `live` and adding a route -- no discovery-page code
// changes needed.

import type { PublicToolStatus } from "@/lib/public-catalog/types";

export type ToolProcessing = "browser" | "server" | "hybrid";
export type ToolAvailability = "available" | "soon";
export type ToolDiscoveryCategory =
  | "organize"
  | "edit"
  | "convert"
  | "sign-fill"
  | "optimize"
  | "secure"
  | "recognize"
  | "image-tools";
export type ToolGlyphName =
  | "compose"
  | "distill"
  | "capture"
  | "render"
  | "inscribe"
  | "seal"
  | "secure"
  | "convert"
  | "recognize";

export type ToolAction = {
  label: string;
  slug: string;
  route?: string;
  live: boolean;
  processing?: ToolProcessing;
  searchAliases?: string[];
  // Populated by resolveLumeoTools() when the admin-controlled DB row says
  // this action isn't live right now -- undefined in the static catalog.
  dbStatus?: PublicToolStatus;
  maintenanceMessage?: string | null;
};

export type LumeoTool = {
  key: ToolGlyphName;
  name: string;
  plain: string;
  tag: string;
  processing: ToolProcessing;
  availability: ToolAvailability;
  primaryRoute?: string;
  actions: ToolAction[];
};

export const PROCESSING_LABEL: Record<ToolProcessing, string> = {
  browser: "Runs in your browser",
  server: "Runs on a private server",
  hybrid: "Local when it can, server when it must",
};

export const DISCOVERY_CATEGORY_LABEL: Record<ToolDiscoveryCategory, string> = {
  organize: "Pages",
  edit: "Edit",
  convert: "Convert",
  "sign-fill": "Sign",
  optimize: "Compress",
  secure: "Protect",
  recognize: "OCR & Text",
  "image-tools": "Images",
};

export const lumeoTools: LumeoTool[] = [
  {
    key: "compose",
    name: "Compose",
    plain: "Organize PDF",
    tag: "Assemble, reorder and reshape a document in one place.",
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/merge",
    actions: [
      { label: "Merge", slug: "merge", route: "/pdf/merge", live: true, searchAliases: ["combine", "join", "join pdfs", "combine pdfs", "put together", "concatenate"] },
      { label: "Split", slug: "split", route: "/pdf/split", live: true, searchAliases: ["separate", "divide", "break apart", "extract pages", "extract range"] },
      { label: "Split by range", slug: "split-range", route: "/pdf/split", live: true },
      { label: "Page Re-Order", slug: "reorder", route: "/pdf/organize", live: true, searchAliases: ["organize", "arrange pages", "move pages", "page order"] },
      { label: "Rotate pages", slug: "rotate", route: "/pdf/organize", live: true, searchAliases: ["turn pages", "orientation"] },
      { label: "Remove pages", slug: "remove-pages", route: "/pdf/organize", live: true, searchAliases: ["delete pages", "drop pages"] },
      { label: "Extract pages", slug: "extract-pages", route: "/pdf/split", live: true },
      { label: "Duplicate page", slug: "duplicate-page", route: "/pdf/organize", live: true },
    ],
  },
  {
    key: "distill",
    name: "Distill",
    plain: "Compress & optimize",
    tag: "Bring the size down and tidy the file up.",
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/compress",
    actions: [
      { label: "Compress", slug: "compress", route: "/pdf/compress", live: true, searchAliases: ["reduce", "reduce size", "shrink", "shrink pdf", "smaller", "smaller pdf", "file size", "make smaller", "save space", "optimize"] },
      { label: "Deep compress", slug: "deep-compress", route: "/pdf/compress", live: true },
      { label: "Grayscale", slug: "grayscale", route: "/pdf/compress", live: true },
      { label: "Flatten", slug: "flatten", live: false },
      { label: "Repair", slug: "repair", live: false },
      { label: "PDF/A", slug: "pdf-a", live: false },
    ],
  },
  {
    key: "capture",
    name: "Capture",
    plain: "Images to PDF",
    tag: "Turn photos and scans into a clean PDF.",
    // Browser-only: JPG/PNG/WEBP to PDF and HEIC to JPEG decode/encode in
    // a worker on-device. HEIC to PDF stays pending until qualified.
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/jpg-to-pdf",
    actions: [
      { label: "JPG to PDF", slug: "jpg-to-pdf", route: "/pdf/jpg-to-pdf", live: true, searchAliases: ["jpeg", "image", "photo", "picture", "photo to pdf", "image to pdf"] },
      { label: "PNG to PDF", slug: "png-to-pdf", route: "/pdf/jpg-to-pdf", live: true },
      { label: "WEBP to PDF", slug: "webp-to-pdf", route: "/pdf/jpg-to-pdf", live: true },
      { label: "HEIC to PDF", slug: "heic-to-pdf", live: false },
      { label: "HEIC to JPEG", slug: "heic-to-jpeg", route: "/heic-to-jpeg", live: true, searchAliases: ["iphone photo", "heif", "image"] },
    ],
  },
  {
    key: "render",
    name: "Render",
    plain: "PDF to images & text",
    tag: "Export pages as images, or pull the content out.",
    // Browser-only: PDF to JPG/PNG/WEBP renders via PDF.js on-device;
    // Extract Text reads the native text layer on-device.
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/pdf-to-jpg",
    actions: [
      { label: "PDF to JPG", slug: "pdf-to-jpg", route: "/pdf/pdf-to-jpg", live: true, searchAliases: ["jpeg", "image", "export", "picture", "pdf to image", "save page as image"] },
      { label: "PDF to PNG", slug: "pdf-to-png", route: "/pdf/pdf-to-jpg", live: true },
      { label: "PDF to WEBP", slug: "pdf-to-webp", route: "/pdf/pdf-to-jpg", live: true },
      { label: "Extract Text", slug: "extract-text", route: "/pdf/extract-text", live: true, searchAliases: ["copy text", "read", "read text", "selectable text", "pull text", "text from pdf"] },
      { label: "PDF to HTML", slug: "pdf-to-html", live: false },
    ],
  },
  {
    key: "inscribe",
    name: "Inscribe",
    plain: "Edit & annotate",
    tag: "Type, highlight, stamp and mark up any page.",
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/edit",
    actions: [
      { label: "Edit PDF", slug: "edit", route: "/pdf/edit", live: true, searchAliases: ["write", "write on pdf", "type", "type on pdf", "change text", "modify", "annotate", "draw", "text", "whiteout"] },
      { label: "Images", slug: "add-images", live: false },
      { label: "Watermark", slug: "watermark", route: "/pdf/watermark", live: true, searchAliases: ["stamp", "brand", "overlay", "logo", "copyright", "mark pdf"] },
      { label: "Page numbers", slug: "page-numbers", route: "/pdf/page-numbers", live: true },
      { label: "Header & footer", slug: "header-footer", route: "/pdf/header-footer", live: true },
      { label: "Crop", slug: "crop", route: "/pdf/crop", live: true, searchAliases: ["trim", "resize", "margins"] },
      { label: "Bookmarks", slug: "bookmarks", live: false },
    ],
  },
  {
    key: "seal",
    name: "Seal",
    plain: "Sign & fill",
    tag: "Complete forms and sign — privately, in the browser.",
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/sign",
    actions: [
      { label: "Sign PDF", slug: "sign", route: "/pdf/sign", live: true, searchAliases: ["signature", "sign document", "e-sign", "esign", "autograph", "initials"] },
      { label: "Fill forms", slug: "fill-forms", live: false },
      { label: "Initials & date", slug: "initials-date", route: "/pdf/sign", live: true },
    ],
  },
  {
    key: "secure",
    name: "Secure",
    plain: "Protect PDF",
    tag: "Lock, unlock, redact and scrub hidden data.",
    processing: "browser",
    availability: "soon",
    actions: [
      { label: "Password & permissions", slug: "password", live: false },
      { label: "Unlock", slug: "unlock", live: false },
      { label: "Redact", slug: "redact", live: false },
      { label: "Remove metadata", slug: "remove-metadata", live: false },
      { label: "Compare", slug: "compare", live: false },
    ],
  },
  {
    key: "convert",
    name: "Convert",
    plain: "Office ↔ PDF",
    tag: "Convert Office documents and PDFs locally in your browser.",
    processing: "browser",
    availability: "available",
    primaryRoute: "/pdf/word-to-pdf",
    actions: [
      { label: "Word to PDF", slug: "word-to-pdf", route: "/pdf/word-to-pdf", live: true, searchAliases: ["doc", "docx", "office", "docx to pdf", "document to pdf", "word document"] },
      { label: "Excel to PDF", slug: "excel-to-pdf", live: false },
      { label: "PowerPoint to PDF", slug: "powerpoint-to-pdf", live: false },
      { label: "PDF to Word", slug: "pdf-to-word", route: "/pdf/pdf-to-word", live: true, searchAliases: ["doc", "docx", "editable", "pdf to docx", "edit in word", "word document"] },
      { label: "HTML to PDF", slug: "html-to-pdf", route: "/pdf/html-to-pdf", live: true, processing: "browser", searchAliases: ["webpage", "website", "css"] },
    ],
  },
  {
    key: "recognize",
    name: "Recognize",
    plain: "OCR — searchable scans",
    tag: "Make scanned PDFs searchable and selectable — via free Tesseract.",
    // On-browser Tesseract (already used inside Edit). Standalone
    // Recognize exposure remains gated; do not flip live/route here.
    processing: "browser",
    availability: "soon",
    actions: [
      { label: "Searchable PDF", slug: "searchable-pdf", live: false },
      { label: "Read scan text", slug: "read-scan-text", live: false },
      { label: "Multi-language", slug: "multi-language", live: false },
      { label: "Deskew", slug: "deskew", live: false },
    ],
  },
];

export const availableTools = lumeoTools.filter((tool) => tool.availability === "available");
export const comingSoonTools = lumeoTools.filter((tool) => tool.availability === "soon");
