// lib/tools/registry.ts
//
// Signature Registry Phase 1a (2026-12-31): the single code source of truth
// for tool identity. Every value here was transcribed verbatim from the
// copies that existed at 35c166bc (catalog, tiles, PdfToolRegistry,
// public-catalog fallback, footer, public routes) and is proven identical
// to that baseline by tests/tool-registry-equivalence.test.ts against
// tests/fixtures/tool-registry-golden.json. Phase 1a changes no visible
// output: surface differences that exist today (discovery category vs
// public-catalog category, tile description vs catalog description) are
// preserved as explicit fields for a later, deliberate visible phase.
//
// Merge (locked) and Split (protected): their entries exist here and are
// golden-checked, but their pages/components are not rewired in Phase 1a.
//
// The Supabase catalog remains the runtime admin overlay (status,
// maintenance, homepage slots) via lib/tools/resolve.ts and
// lib/public-catalog/data.ts; this registry is code truth for identity
// and content defaults. `processing` is the privacy contract: document
// processing is on-browser only for every tool.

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
export type TileAccent = "sage" | "brass";

export interface BrandGroup {
  key: ToolGlyphName;
  name: string;
  plain: string;
  tag: string;
  processing: ToolProcessing;
  availability: ToolAvailability;
  primaryRoute?: string;
  accent: TileAccent;
  category: ToolDiscoveryCategory;
}

export interface ToolRegistryEntry {
  slug: string;
  label: string;
  brandGroup: ToolGlyphName;
  route?: string;
  live: boolean;
  processing: "browser";
  /** Set only where the pre-registry catalog carried an action-level override. */
  actionProcessing?: ToolProcessing;
  searchAliases?: string[];
  category: ToolDiscoveryCategory;
  /** True for the one canonical action that owns each live route (17). */
  routeOwner?: boolean;
  index?: boolean;
  plainName?: string;
  tileDescription?: string;
  popular?: boolean;
  catalogSlug?: string;
  catalogTitle?: string;
  catalogDescription?: string;
  publicCategorySlug?: string;
  fallbackOrder?: number;
  routeOrder?: number;
  sitemap?: {
    changeFrequency: "weekly" | "monthly";
    priority: number;
    lastModified?: string;
  };
  footerLabel?: string;
  footerOrder?: number;
  pdfTool?: {
    slug: string;
    shortTitle: string;
    status: "live" | "coming-next" | "planned";
    browserNote: string;
    engineNote: string;
    accepted: string;
    bullets: string[];
  };
}

export const PROCESSING_LABEL: Record<ToolProcessing, string> = {
  "browser": "Runs in your browser",
  "server": "Runs on a private server",
  "hybrid": "Local when it can, server when it must"
};

export const DISCOVERY_CATEGORIES: { id: ToolDiscoveryCategory; label: string }[] = [
  {
    "id": "organize",
    "label": "Pages"
  },
  {
    "id": "edit",
    "label": "Edit"
  },
  {
    "id": "convert",
    "label": "Convert"
  },
  {
    "id": "sign-fill",
    "label": "Sign"
  },
  {
    "id": "optimize",
    "label": "Compress"
  },
  {
    "id": "secure",
    "label": "Protect"
  },
  {
    "id": "recognize",
    "label": "OCR & Text"
  },
  {
    "id": "image-tools",
    "label": "Images"
  }
];

export const DISCOVERY_CATEGORY_LABEL: Record<ToolDiscoveryCategory, string> =
  Object.fromEntries(DISCOVERY_CATEGORIES.map((c) => [c.id, c.label])) as Record<
    ToolDiscoveryCategory,
    string
  >;

export const BRAND_GROUPS: BrandGroup[] = [
  {
    "key": "compose",
    "name": "Compose",
    "plain": "Organize PDF",
    "tag": "Assemble, reorder and reshape a document in one place.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/merge",
    "accent": "sage",
    "category": "organize"
  },
  {
    "key": "distill",
    "name": "Distill",
    "plain": "Compress & optimize",
    "tag": "Bring the size down and tidy the file up.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/compress",
    "accent": "sage",
    "category": "optimize"
  },
  {
    "key": "capture",
    "name": "Capture",
    "plain": "Images to PDF",
    "tag": "Turn photos and scans into a clean PDF.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/jpg-to-pdf",
    "accent": "sage",
    "category": "convert"
  },
  {
    "key": "render",
    "name": "Render",
    "plain": "PDF to images & text",
    "tag": "Export pages as images, or pull the content out.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/pdf-to-jpg",
    "accent": "sage",
    "category": "convert"
  },
  {
    "key": "inscribe",
    "name": "Inscribe",
    "plain": "Edit & annotate",
    "tag": "Type, highlight, stamp and mark up any page.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/edit",
    "accent": "sage",
    "category": "edit"
  },
  {
    "key": "seal",
    "name": "Seal",
    "plain": "Sign & fill",
    "tag": "Complete forms and sign — privately, in the browser.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/sign",
    "accent": "brass",
    "category": "sign-fill"
  },
  {
    "key": "secure",
    "name": "Secure",
    "plain": "Protect PDF",
    "tag": "Lock, unlock, redact and scrub hidden data.",
    "processing": "browser",
    "availability": "soon",
    "accent": "brass",
    "category": "secure"
  },
  {
    "key": "convert",
    "name": "Convert",
    "plain": "Office ↔ PDF",
    "tag": "Convert Office documents and PDFs locally in your browser.",
    "processing": "browser",
    "availability": "available",
    "primaryRoute": "/pdf/word-to-pdf",
    "accent": "brass",
    "category": "convert"
  },
  {
    "key": "recognize",
    "name": "Recognize",
    "plain": "OCR — searchable scans",
    "tag": "Make scanned PDFs searchable and selectable — via free Tesseract.",
    "processing": "browser",
    "availability": "soon",
    "accent": "sage",
    "category": "recognize"
  }
];

export const PUBLIC_CATALOG_CATEGORIES: {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}[] = [
  {
    "slug": "organize-pdf",
    "name": "Organize PDF",
    "description": "Arrange, merge, split, and prepare document structure.",
    "sortOrder": 10
  },
  {
    "slug": "optimize-pdf",
    "name": "Optimize PDF",
    "description": "Reduce weight and prepare files for sharing.",
    "sortOrder": 20
  },
  {
    "slug": "convert-to-pdf",
    "name": "Convert to PDF",
    "description": "Turn source files into polished PDFs.",
    "sortOrder": 30
  },
  {
    "slug": "convert-from-pdf",
    "name": "Convert from PDF",
    "description": "Export PDF pages into practical formats.",
    "sortOrder": 40
  },
  {
    "slug": "edit-pdf",
    "name": "Edit & Sign",
    "description": "Edit, sign, and add page details to PDF documents.",
    "sortOrder": 50
  },
  {
    "slug": "image-tools",
    "name": "Image Tools",
    "description": "Convert and prepare image files in your browser.",
    "sortOrder": 60
  }
];

export const TOOL_REGISTRY: ToolRegistryEntry[] = [
  {
    "slug": "merge",
    "label": "Merge",
    "brandGroup": "compose",
    "route": "/pdf/merge",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "combine",
      "join",
      "join pdfs",
      "combine pdfs",
      "put together",
      "concatenate"
    ],
    "category": "organize",
    "routeOwner": true,
    "index": true,
    "plainName": "Merge PDF",
    "tileDescription": "Combine multiple PDFs into one document.",
    "popular": true,
    "catalogSlug": "merge",
    "catalogTitle": "Merge PDF",
    "catalogDescription": "Combine multiple PDF files into one clean document.",
    "publicCategorySlug": "organize-pdf",
    "fallbackOrder": 0,
    "routeOrder": 4,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "Merge PDF",
    "footerOrder": 3,
    "pdfTool": {
      "slug": "merge",
      "shortTitle": "Merge",
      "status": "live",
      "browserNote": "Browser-first merge",
      "engineNote": "Live now",
      "accepted": "PDF files",
      "bullets": [
        "Arrange PDFs in order",
        "Smart A4 output styles",
        "Local download cleanup"
      ]
    }
  },
  {
    "slug": "split",
    "label": "Split",
    "brandGroup": "compose",
    "route": "/pdf/split",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "separate",
      "divide",
      "break apart",
      "extract pages",
      "extract range"
    ],
    "category": "organize",
    "routeOwner": true,
    "index": true,
    "plainName": "Split PDF",
    "tileDescription": "Extract page ranges or separate a PDF into smaller files.",
    "popular": false,
    "catalogSlug": "split",
    "catalogTitle": "Split PDF",
    "catalogDescription": "Extract selected pages or separate one PDF into smaller files.",
    "publicCategorySlug": "organize-pdf",
    "fallbackOrder": 1,
    "routeOrder": 5,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "Split PDF",
    "footerOrder": 4,
    "pdfTool": {
      "slug": "split",
      "shortTitle": "Split",
      "status": "live",
      "browserNote": "Browser-first split",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Extract selected pages",
        "Split by page ranges",
        "Split every page",
        "Output naming",
        "Cleanup after download"
      ]
    }
  },
  {
    "slug": "split-range",
    "label": "Split by range",
    "brandGroup": "compose",
    "route": "/pdf/split",
    "live": true,
    "processing": "browser",
    "category": "organize"
  },
  {
    "slug": "reorder",
    "label": "Page Re-Order",
    "brandGroup": "compose",
    "route": "/pdf/organize",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "organize",
      "arrange pages",
      "move pages",
      "page order"
    ],
    "category": "organize",
    "routeOwner": true,
    "index": true,
    "plainName": "Organize PDF",
    "tileDescription": "Reorder, rotate, duplicate, or remove PDF pages.",
    "popular": false,
    "catalogSlug": "reorder",
    "catalogTitle": "Organize PDF",
    "catalogDescription": "Reorder, rotate, duplicate, or remove pages in one document.",
    "publicCategorySlug": "organize-pdf",
    "fallbackOrder": 8,
    "routeOrder": 10,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-04"
    },
    "pdfTool": {
      "slug": "organize",
      "shortTitle": "Organize",
      "status": "live",
      "browserNote": "Browser-first organizing",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Drag to reorder pages",
        "Rotate 90/180/270 degrees",
        "Duplicate or delete pages",
        "Bulk select and act on many pages",
        "Local download cleanup"
      ]
    }
  },
  {
    "slug": "rotate",
    "label": "Rotate pages",
    "brandGroup": "compose",
    "route": "/pdf/organize",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "turn pages",
      "orientation"
    ],
    "category": "organize"
  },
  {
    "slug": "remove-pages",
    "label": "Remove pages",
    "brandGroup": "compose",
    "route": "/pdf/organize",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "delete pages",
      "drop pages"
    ],
    "category": "organize"
  },
  {
    "slug": "extract-pages",
    "label": "Extract pages",
    "brandGroup": "compose",
    "route": "/pdf/split",
    "live": true,
    "processing": "browser",
    "category": "organize"
  },
  {
    "slug": "duplicate-page",
    "label": "Duplicate page",
    "brandGroup": "compose",
    "route": "/pdf/organize",
    "live": true,
    "processing": "browser",
    "category": "organize"
  },
  {
    "slug": "compress",
    "label": "Compress",
    "brandGroup": "distill",
    "route": "/pdf/compress",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "reduce",
      "reduce size",
      "shrink",
      "shrink pdf",
      "smaller",
      "smaller pdf",
      "file size",
      "make smaller",
      "save space",
      "optimize"
    ],
    "category": "optimize",
    "routeOwner": true,
    "index": true,
    "plainName": "Compress PDF",
    "tileDescription": "Reduce PDF file size with clear quality controls.",
    "popular": true,
    "catalogSlug": "compress",
    "catalogTitle": "Compress PDF",
    "catalogDescription": "Reduce PDF file size for sharing and uploads.",
    "publicCategorySlug": "optimize-pdf",
    "fallbackOrder": 2,
    "routeOrder": 6,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "Compress PDF",
    "footerOrder": 5,
    "pdfTool": {
      "slug": "compress",
      "shortTitle": "Compress",
      "status": "live",
      "browserNote": "Browser-first compression",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Profile-based compression",
        "Local document analysis",
        "Quality control",
        "Actual output validation"
      ]
    }
  },
  {
    "slug": "deep-compress",
    "label": "Deep compress",
    "brandGroup": "distill",
    "route": "/pdf/compress",
    "live": true,
    "processing": "browser",
    "category": "optimize"
  },
  {
    "slug": "grayscale",
    "label": "Grayscale",
    "brandGroup": "distill",
    "route": "/pdf/compress",
    "live": true,
    "processing": "browser",
    "category": "optimize"
  },
  {
    "slug": "flatten",
    "label": "Flatten",
    "brandGroup": "distill",
    "live": false,
    "processing": "browser",
    "category": "optimize"
  },
  {
    "slug": "repair",
    "label": "Repair",
    "brandGroup": "distill",
    "live": false,
    "processing": "browser",
    "category": "optimize"
  },
  {
    "slug": "pdf-a",
    "label": "PDF/A",
    "brandGroup": "distill",
    "live": false,
    "processing": "browser",
    "category": "optimize"
  },
  {
    "slug": "jpg-to-pdf",
    "label": "JPG to PDF",
    "brandGroup": "capture",
    "route": "/pdf/jpg-to-pdf",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "jpeg",
      "image",
      "photo",
      "picture",
      "photo to pdf",
      "image to pdf"
    ],
    "category": "convert",
    "routeOwner": true,
    "index": true,
    "plainName": "JPG to PDF",
    "tileDescription": "Turn JPG, PNG, or WebP images into one PDF.",
    "popular": false,
    "catalogSlug": "jpg-to-pdf",
    "catalogTitle": "JPG to PDF",
    "catalogDescription": "Convert images into a clean PDF document.",
    "publicCategorySlug": "convert-to-pdf",
    "fallbackOrder": 3,
    "routeOrder": 7,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "JPG to PDF",
    "footerOrder": 2,
    "pdfTool": {
      "slug": "jpg-to-pdf",
      "shortTitle": "JPG to PDF",
      "status": "live",
      "browserNote": "Browser-first generation",
      "engineNote": "Live now",
      "accepted": "JPG and image files",
      "bullets": [
        "Add multiple images",
        "Reorder images",
        "A4 or original size",
        "Portrait or landscape",
        "Margins and quality",
        "Output filename"
      ]
    }
  },
  {
    "slug": "png-to-pdf",
    "label": "PNG to PDF",
    "brandGroup": "capture",
    "route": "/pdf/jpg-to-pdf",
    "live": true,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "webp-to-pdf",
    "label": "WEBP to PDF",
    "brandGroup": "capture",
    "route": "/pdf/jpg-to-pdf",
    "live": true,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "heic-to-pdf",
    "label": "HEIC to PDF",
    "brandGroup": "capture",
    "live": false,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "heic-to-jpeg",
    "label": "HEIC to JPEG",
    "brandGroup": "capture",
    "route": "/heic-to-jpeg",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "iphone photo",
      "heif",
      "image"
    ],
    "category": "image-tools",
    "routeOwner": true,
    "index": true,
    "plainName": "HEIC to JPEG",
    "tileDescription": "Convert iPhone HEIC photos to high-quality JPEG.",
    "popular": false,
    "catalogSlug": "heic-to-jpeg",
    "catalogTitle": "HEIC to JPEG",
    "catalogDescription": "Convert iPhone HEIC photos to high-quality JPEG in your browser.",
    "publicCategorySlug": "image-tools",
    "fallbackOrder": 16,
    "routeOrder": 0,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    }
  },
  {
    "slug": "pdf-to-jpg",
    "label": "PDF to JPG",
    "brandGroup": "render",
    "route": "/pdf/pdf-to-jpg",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "jpeg",
      "image",
      "export",
      "picture",
      "pdf to image",
      "save page as image"
    ],
    "category": "convert",
    "routeOwner": true,
    "index": true,
    "plainName": "PDF to JPG",
    "tileDescription": "Export PDF pages as sharp image files.",
    "popular": false,
    "catalogSlug": "pdf-to-jpg",
    "catalogTitle": "PDF to JPG",
    "catalogDescription": "Export PDF pages as image files.",
    "publicCategorySlug": "convert-from-pdf",
    "fallbackOrder": 4,
    "routeOrder": 8,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "pdfTool": {
      "slug": "pdf-to-jpg",
      "shortTitle": "PDF to JPG",
      "status": "live",
      "browserNote": "Browser-first rendering",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Page selection",
        "JPG output",
        "Quality control",
        "DPI presets",
        "ZIP download for multiple pages"
      ]
    }
  },
  {
    "slug": "pdf-to-png",
    "label": "PDF to PNG",
    "brandGroup": "render",
    "route": "/pdf/pdf-to-jpg",
    "live": true,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "pdf-to-webp",
    "label": "PDF to WEBP",
    "brandGroup": "render",
    "route": "/pdf/pdf-to-jpg",
    "live": true,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "extract-text",
    "label": "Extract Text",
    "brandGroup": "render",
    "route": "/pdf/extract-text",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "copy text",
      "read",
      "read text",
      "selectable text",
      "pull text",
      "text from pdf"
    ],
    "category": "recognize",
    "routeOwner": true,
    "index": true,
    "plainName": "Extract Text",
    "tileDescription": "Read, search, and export selectable PDF text.",
    "popular": false,
    "catalogSlug": "extract-text",
    "catalogTitle": "Extract Text",
    "catalogDescription": "Pull selectable text out of a PDF and read or export it.",
    "publicCategorySlug": "convert-from-pdf",
    "fallbackOrder": 10,
    "routeOrder": 11,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-04"
    },
    "pdfTool": {
      "slug": "extract-text",
      "shortTitle": "Extract Text",
      "status": "live",
      "browserNote": "Browser-first extraction",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Per-page text panels",
        "Search across all pages",
        "Selective page-range extraction",
        "Export as TXT, JSON, or CSV",
        "Copy per page or copy all"
      ]
    }
  },
  {
    "slug": "pdf-to-html",
    "label": "PDF to HTML",
    "brandGroup": "render",
    "live": false,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "edit",
    "label": "Edit PDF",
    "brandGroup": "inscribe",
    "route": "/pdf/edit",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "write",
      "write on pdf",
      "type",
      "type on pdf",
      "change text",
      "modify",
      "annotate",
      "draw",
      "text",
      "whiteout"
    ],
    "category": "edit",
    "routeOwner": true,
    "index": true,
    "plainName": "Edit PDF",
    "tileDescription": "Add text, drawings, shapes, and whiteout boxes.",
    "popular": true,
    "catalogSlug": "edit",
    "catalogTitle": "Edit PDF",
    "catalogDescription": "Add text, freehand drawing, shapes, and whiteout boxes to a PDF.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 11,
    "routeOrder": 12,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "Edit PDF",
    "footerOrder": 6,
    "pdfTool": {
      "slug": "edit",
      "shortTitle": "Edit PDF",
      "status": "live",
      "browserNote": "Browser-first editing",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Click-to-type text boxes",
        "Freehand ink with adjustable color and thickness",
        "Rectangle, ellipse, line, and highlight shapes",
        "Whiteout boxes (visual only)",
        "Undo/redo"
      ]
    }
  },
  {
    "slug": "add-images",
    "label": "Images",
    "brandGroup": "inscribe",
    "live": false,
    "processing": "browser",
    "category": "edit"
  },
  {
    "slug": "watermark",
    "label": "Watermark",
    "brandGroup": "inscribe",
    "route": "/pdf/watermark",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "stamp",
      "brand",
      "overlay",
      "logo",
      "copyright",
      "mark pdf"
    ],
    "category": "edit",
    "routeOwner": true,
    "index": true,
    "plainName": "Watermark PDF",
    "tileDescription": "Apply a text or image watermark across PDF pages.",
    "popular": false,
    "catalogSlug": "watermark",
    "catalogTitle": "Watermark PDF",
    "catalogDescription": "Add a text or image watermark to a PDF.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 12,
    "routeOrder": 13,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "pdfTool": {
      "slug": "watermark",
      "shortTitle": "Watermark",
      "status": "live",
      "browserNote": "Browser-first watermarking",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Text watermark with font, color, and rotation",
        "Image watermark (PNG with transparency, or JPG)",
        "Single anchor or tiled placement",
        "All pages, first page, odd/even, or a custom range",
        "Undo/redo"
      ]
    }
  },
  {
    "slug": "page-numbers",
    "label": "Page numbers",
    "brandGroup": "inscribe",
    "route": "/pdf/page-numbers",
    "live": true,
    "processing": "browser",
    "category": "edit",
    "routeOwner": true,
    "index": true,
    "plainName": "Page Numbers",
    "tileDescription": "Add page numbers in the style and position you choose.",
    "popular": false,
    "catalogSlug": "page-numbers",
    "catalogTitle": "Page Numbers",
    "catalogDescription": "Add page numbers to a PDF.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 14,
    "routeOrder": 15,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    }
  },
  {
    "slug": "header-footer",
    "label": "Header & footer",
    "brandGroup": "inscribe",
    "route": "/pdf/header-footer",
    "live": true,
    "processing": "browser",
    "category": "edit",
    "routeOwner": true,
    "index": true,
    "plainName": "Header & Footer",
    "tileDescription": "Add running headers or footers across PDF pages.",
    "popular": false,
    "catalogSlug": "header-footer",
    "catalogTitle": "Header & Footer",
    "catalogDescription": "Add a header and footer to a PDF.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 15,
    "routeOrder": 16,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-04"
    }
  },
  {
    "slug": "crop",
    "label": "Crop",
    "brandGroup": "inscribe",
    "route": "/pdf/crop",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "trim",
      "resize",
      "margins"
    ],
    "category": "edit",
    "routeOwner": true,
    "index": true,
    "plainName": "Crop PDF",
    "tileDescription": "Crop PDF pages to a precise custom rectangle.",
    "popular": false,
    "catalogSlug": "crop",
    "catalogTitle": "Crop PDF",
    "catalogDescription": "Crop PDF pages to a custom rectangle.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 13,
    "routeOrder": 14,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-04"
    }
  },
  {
    "slug": "bookmarks",
    "label": "Bookmarks",
    "brandGroup": "inscribe",
    "live": false,
    "processing": "browser",
    "category": "edit"
  },
  {
    "slug": "sign",
    "label": "Sign PDF",
    "brandGroup": "seal",
    "route": "/pdf/sign",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "signature",
      "sign document",
      "e-sign",
      "esign",
      "autograph",
      "initials"
    ],
    "category": "sign-fill",
    "routeOwner": true,
    "index": true,
    "plainName": "Sign PDF",
    "tileDescription": "Add a signature or initials to any PDF page.",
    "popular": true,
    "catalogSlug": "sign",
    "catalogTitle": "Sign PDF",
    "catalogDescription": "Draw or type your signature and place it on any page.",
    "publicCategorySlug": "edit-pdf",
    "fallbackOrder": 5,
    "routeOrder": 9,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "pdfTool": {
      "slug": "sign",
      "shortTitle": "Sign",
      "status": "live",
      "browserNote": "Browser-first signing",
      "engineNote": "Live now",
      "accepted": "one PDF file",
      "bullets": [
        "Draw signature",
        "Type signature",
        "Drag to position",
        "Resize signature",
        "Any page"
      ]
    }
  },
  {
    "slug": "fill-forms",
    "label": "Fill forms",
    "brandGroup": "seal",
    "live": false,
    "processing": "browser",
    "category": "sign-fill"
  },
  {
    "slug": "initials-date",
    "label": "Initials & date",
    "brandGroup": "seal",
    "route": "/pdf/sign",
    "live": true,
    "processing": "browser",
    "category": "sign-fill"
  },
  {
    "slug": "password",
    "label": "Password & permissions",
    "brandGroup": "secure",
    "live": false,
    "processing": "browser",
    "category": "secure"
  },
  {
    "slug": "unlock",
    "label": "Unlock",
    "brandGroup": "secure",
    "live": false,
    "processing": "browser",
    "category": "secure"
  },
  {
    "slug": "redact",
    "label": "Redact",
    "brandGroup": "secure",
    "live": false,
    "processing": "browser",
    "category": "secure"
  },
  {
    "slug": "remove-metadata",
    "label": "Remove metadata",
    "brandGroup": "secure",
    "live": false,
    "processing": "browser",
    "category": "secure"
  },
  {
    "slug": "compare",
    "label": "Compare",
    "brandGroup": "secure",
    "live": false,
    "processing": "browser",
    "category": "secure"
  },
  {
    "slug": "word-to-pdf",
    "label": "Word to PDF",
    "brandGroup": "convert",
    "route": "/pdf/word-to-pdf",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "doc",
      "docx",
      "office",
      "docx to pdf",
      "document to pdf",
      "word document"
    ],
    "category": "convert",
    "routeOwner": true,
    "index": true,
    "plainName": "Word to PDF",
    "tileDescription": "Convert Word documents to PDF locally in your browser.",
    "popular": true,
    "catalogSlug": "word-to-pdf",
    "catalogTitle": "Word to PDF",
    "catalogDescription": "Convert Word documents to PDF locally in your browser.",
    "publicCategorySlug": "convert-to-pdf",
    "fallbackOrder": 6,
    "routeOrder": 17,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "Word to PDF",
    "footerOrder": 0,
    "pdfTool": {
      "slug": "word-to-pdf",
      "shortTitle": "Word to PDF",
      "status": "live",
      "browserNote": "Browser-only conversion",
      "engineNote": "Local Office engine",
      "accepted": "DOCX and DOC files",
      "bullets": [
        "Preserves layout and fonts",
        "Handles tables and images",
        "Up to 250 MB",
        "Document is not uploaded for conversion"
      ]
    }
  },
  {
    "slug": "excel-to-pdf",
    "label": "Excel to PDF",
    "brandGroup": "convert",
    "live": false,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "powerpoint-to-pdf",
    "label": "PowerPoint to PDF",
    "brandGroup": "convert",
    "live": false,
    "processing": "browser",
    "category": "convert"
  },
  {
    "slug": "pdf-to-word",
    "label": "PDF to Word",
    "brandGroup": "convert",
    "route": "/pdf/pdf-to-word",
    "live": true,
    "processing": "browser",
    "searchAliases": [
      "doc",
      "docx",
      "editable",
      "pdf to docx",
      "edit in word",
      "word document"
    ],
    "category": "convert",
    "routeOwner": true,
    "index": true,
    "plainName": "PDF to Word",
    "tileDescription": "Convert PDF pages into an editable Word file.",
    "popular": true,
    "catalogSlug": "pdf-to-word",
    "catalogTitle": "PDF to Word",
    "catalogDescription": "Reconstruct PDF documents into editable Word files locally.",
    "publicCategorySlug": "convert-from-pdf",
    "fallbackOrder": 7,
    "routeOrder": 18,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-06"
    },
    "footerLabel": "PDF to Word",
    "footerOrder": 1,
    "pdfTool": {
      "slug": "pdf-to-word",
      "shortTitle": "PDF to Word",
      "status": "live",
      "browserNote": "Browser-only reconstruction",
      "engineNote": "Local reconstruction",
      "accepted": "one PDF file",
      "bullets": [
        "Editable text where reliably reconstructable",
        "Preserves page geometry and graphics",
        "Up to 250 MB",
        "PDF is not uploaded for conversion"
      ]
    }
  },
  {
    "slug": "html-to-pdf",
    "label": "HTML to PDF",
    "brandGroup": "convert",
    "route": "/pdf/html-to-pdf",
    "live": true,
    "processing": "browser",
    "actionProcessing": "browser",
    "searchAliases": [
      "webpage",
      "website",
      "css"
    ],
    "category": "convert",
    "routeOwner": true,
    "index": true,
    "plainName": "HTML to PDF",
    "tileDescription": "Turn HTML and CSS into a downloadable PDF.",
    "popular": false,
    "catalogSlug": "html-to-pdf",
    "catalogTitle": "HTML to PDF",
    "catalogDescription": "Turn HTML and CSS into a downloadable PDF.",
    "publicCategorySlug": "convert-to-pdf",
    "fallbackOrder": 9,
    "routeOrder": 19,
    "sitemap": {
      "changeFrequency": "monthly",
      "priority": 0.8,
      "lastModified": "2026-10-04"
    },
    "pdfTool": {
      "slug": "html-to-pdf",
      "shortTitle": "HTML to PDF",
      "status": "live",
      "browserNote": "Browser-first generation",
      "engineNote": "Live now",
      "accepted": "HTML/CSS you type or paste",
      "bullets": [
        "Live preview as you type",
        "Page size and orientation control",
        "Margin presets",
        "Starter templates"
      ]
    }
  },
  {
    "slug": "searchable-pdf",
    "label": "Searchable PDF",
    "brandGroup": "recognize",
    "live": false,
    "processing": "browser",
    "category": "recognize"
  },
  {
    "slug": "read-scan-text",
    "label": "Read scan text",
    "brandGroup": "recognize",
    "live": false,
    "processing": "browser",
    "category": "recognize"
  },
  {
    "slug": "multi-language",
    "label": "Multi-language",
    "brandGroup": "recognize",
    "live": false,
    "processing": "browser",
    "category": "recognize"
  },
  {
    "slug": "deskew",
    "label": "Deskew",
    "brandGroup": "recognize",
    "live": false,
    "processing": "browser",
    "category": "recognize"
  }
];

export const STATIC_PUBLIC_ROUTES: {
  path: string;
  changeFrequency: "weekly" | "monthly";
  priority: number;
  lastModified?: string;
  routeOrder: number;
}[] = [
  {
    "path": "/",
    "changeFrequency": "weekly",
    "priority": 1,
    "lastModified": "2026-10-03",
    "routeOrder": 1
  },
  {
    "path": "/pdf",
    "changeFrequency": "weekly",
    "priority": 0.9,
    "lastModified": "2026-10-04",
    "routeOrder": 2
  },
  {
    "path": "/pdf-tools",
    "changeFrequency": "weekly",
    "priority": 0.9,
    "lastModified": "2026-10-06",
    "routeOrder": 3
  },
  {
    "path": "/guides",
    "changeFrequency": "monthly",
    "priority": 0.65,
    "routeOrder": 20
  },
  {
    "path": "/about",
    "changeFrequency": "monthly",
    "priority": 0.7,
    "routeOrder": 21
  },
  {
    "path": "/privacy",
    "changeFrequency": "monthly",
    "priority": 0.5,
    "routeOrder": 22
  },
  {
    "path": "/terms",
    "changeFrequency": "monthly",
    "priority": 0.5,
    "routeOrder": 23
  },
  {
    "path": "/security",
    "changeFrequency": "monthly",
    "priority": 0.55,
    "routeOrder": 24
  },
  {
    "path": "/accessibility",
    "changeFrequency": "monthly",
    "priority": 0.5,
    "routeOrder": 25
  },
  {
    "path": "/contact",
    "changeFrequency": "monthly",
    "priority": 0.55,
    "routeOrder": 26
  }
];

export const HOMEPAGE_FALLBACK_SLUGS: string[] = [
  "merge",
  "split",
  "compress",
  "jpg-to-pdf",
  "pdf-to-jpg"
];

export const ROUTE_TOOLS: ToolRegistryEntry[] = TOOL_REGISTRY.filter(
  (entry) => entry.routeOwner,
);

export function getToolBySlug(slug: string): ToolRegistryEntry | undefined {
  return TOOL_REGISTRY.find((entry) => entry.slug === slug);
}

export function getToolByRoute(route: string): ToolRegistryEntry | undefined {
  return ROUTE_TOOLS.find((entry) => entry.route === route);
}

export const FOOTER_TOOL_LINKS: { label: string; href: string }[] = ROUTE_TOOLS
  .filter((entry) => entry.footerOrder !== undefined)
  .sort((a, b) => (a.footerOrder ?? 0) - (b.footerOrder ?? 0))
  .map((entry) => ({ label: entry.footerLabel ?? entry.plainName ?? entry.label, href: entry.route ?? "" }));

export interface RegistryPublicTool {
  toolSlug: string;
  toolName: string;
  shortDescription: string;
  route: string;
  iconKey: string;
  status: "active" | "beta" | "coming_soon" | "hidden" | "maintenance";
  isEnabled: boolean;
  maintenanceMessage: string | null;
  categorySlug: string;
  categoryName: string;
  categoryDescription: string;
  categorySortOrder: number;
  toolSortOrder: number;
}

/**
 * Static registry listing used ONLY to name the tools in the fail-closed
 * unavailable state and the non-production CI fixture catalog (see
 * lib/public-catalog/fallback.ts). Its enabled/active values must never
 * reach a public surface directly in production.
 */
export function registryPublicTools(): RegistryPublicTool[] {
  return [...ROUTE_TOOLS]
    .sort((a, b) => (a.fallbackOrder ?? 0) - (b.fallbackOrder ?? 0))
    .map((entry, index) => {
      const category =
        PUBLIC_CATALOG_CATEGORIES.find((c) => c.slug === entry.publicCategorySlug) ??
        PUBLIC_CATALOG_CATEGORIES[4];
      return {
        toolSlug: entry.catalogSlug ?? entry.slug,
        toolName: entry.catalogTitle ?? entry.label,
        shortDescription: entry.catalogDescription ?? "",
        route: entry.route ?? "",
        iconKey: entry.catalogSlug ?? entry.slug,
        status: entry.live ? ("active" as const) : ("coming_soon" as const),
        isEnabled: true,
        maintenanceMessage: null,
        categorySlug: category.slug,
        categoryName: category.name,
        categoryDescription: category.description,
        categorySortOrder: category.sortOrder,
        toolSortOrder: (index + 1) * 10,
      };
    });
}

export interface PdfToolDefinitionShape {
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  route: string;
  status: "live" | "coming-next" | "planned";
  browserNote: string;
  engineNote: string;
  accepted: string;
  bullets: string[];
}

export function pdfToolDefinitions(): PdfToolDefinitionShape[] {
  return [...ROUTE_TOOLS]
    .filter((entry) => entry.pdfTool)
    .sort((a, b) => (a.fallbackOrder ?? 0) - (b.fallbackOrder ?? 0))
    .flatMap((entry) =>
      entry.pdfTool
        ? [
            {
              slug: entry.pdfTool.slug,
              title: entry.catalogTitle ?? entry.label,
              shortTitle: entry.pdfTool.shortTitle,
              description: entry.catalogDescription ?? "",
              route: entry.route ?? "",
              status: entry.pdfTool.status,
              browserNote: entry.pdfTool.browserNote,
              engineNote: entry.pdfTool.engineNote,
              accepted: entry.pdfTool.accepted,
              bullets: entry.pdfTool.bullets,
            },
          ]
        : [],
    );
}

export type ToolDiscoveryAvailability =
  | "active"
  | "beta"
  | "maintenance"
  | "coming_soon"
  | "hidden";

export type Tile = {
  slug: string;
  route: string;
  label: string;
  description: string;
  glyph: ToolGlyphName;
  accent: TileAccent;
  category: ToolDiscoveryCategory;
  categoryLabel: string;
  brandedCategory: string;
  processing: ToolProcessing;
  availability: ToolDiscoveryAvailability;
  maintenanceMessage: string | null;
  aliases: string[];
  capabilities: string[];
  popular: boolean;
};

export interface RegistryTileSourceAction {
  label: string;
  slug: string;
  route?: string;
  live: boolean;
  processing?: ToolProcessing;
  searchAliases?: string[];
  dbStatus?: string;
  maintenanceMessage?: string | null;
}

export interface RegistryTileSourceTool {
  key: ToolGlyphName;
  name: string;
  tag: string;
  processing: ToolProcessing;
  availability: ToolAvailability;
  actions: RegistryTileSourceAction[];
}

function actionAvailability(
  action: RegistryTileSourceAction,
  toolAvailability: ToolAvailability,
): ToolDiscoveryAvailability {
  if (action.dbStatus === "hidden") return "hidden";
  if (action.dbStatus === "maintenance") return "maintenance";
  if (action.dbStatus === "coming_soon") return "coming_soon";
  if (action.live) return action.dbStatus === "beta" ? "beta" : "active";
  return toolAvailability === "soon" ? "coming_soon" : "maintenance";
}

function buildAllRegistryTiles(tools: RegistryTileSourceTool[]): Tile[] {
  const byRoute = new Map<string, Tile>();

  for (const tool of tools) {
    const brand = BRAND_GROUPS.find((group) => group.key === tool.key);
    for (const action of tool.actions) {
      if (!action.route) continue;
      const entry = getToolBySlug(action.slug);
      const category = entry?.category ?? brand?.category ?? "organize";

      const existing = byRoute.get(action.route);
      if (existing) {
        existing.capabilities.push(action.label);
        existing.aliases.push(action.slug, ...(action.searchAliases ?? []));
        continue;
      }

      byRoute.set(action.route, {
        slug: action.slug,
        route: action.route,
        label: entry?.plainName ?? action.label,
        description: entry?.tileDescription ?? tool.tag,
        glyph: tool.key,
        accent: brand?.accent ?? "sage",
        category,
        categoryLabel: DISCOVERY_CATEGORY_LABEL[category],
        brandedCategory: tool.name,
        processing: action.processing ?? tool.processing,
        availability: actionAvailability(action, tool.availability),
        maintenanceMessage: action.maintenanceMessage ?? null,
        aliases: [action.slug, ...(action.searchAliases ?? [])],
        capabilities: [action.label],
        popular: entry?.popular ?? false,
      });
    }
  }

  return Array.from(byRoute.values()).map((tile) => ({
    ...tile,
    aliases: Array.from(new Set(tile.aliases)),
    capabilities: Array.from(new Set(tile.capabilities)),
  }));
}

export function buildRegistryTiles(tools: RegistryTileSourceTool[]): Tile[] {
  return buildAllRegistryTiles(tools)
    .filter((tile) => tile.availability === "active" || tile.availability === "beta")
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function buildRegistryDiscoveryTiles(tools: RegistryTileSourceTool[]): Tile[] {
  return buildAllRegistryTiles(tools).filter((tile) => tile.availability !== "hidden");
}
