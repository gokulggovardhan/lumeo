// lib/tools/registry-content.ts
//
// Signature Registry Phase 1a content half: visible below-tool SEO module
// copy and guides FAQ copy, transcribed verbatim from
// components/pdf/ToolSeoContent.tsx and components/pdf/toolFaqs.ts at
// 35c166bc and golden-checked by tests/tool-registry-equivalence.test.ts.
// Kept separate from lib/tools/registry.ts so discovery/search client code
// never pulls FAQ/SEO text into its bundle. The two FAQ sets differ today
// (seoModule faqs vs guides faqs); Phase 1a preserves both verbatim --
// unifying them is a later visible-content phase, not this refactor.
// Merge/Split entries are included and golden-checked; their pages are
// not rewired in Phase 1a.

export type FaqItem = { question: string; answer: string };
export type RelatedTool = { href: string; label: string };

export type ToolSeoEntry = {
  heading: string;
  intro: string;
  detail: string;
  capabilities: readonly string[];
  steps?: readonly string[];
  relatedTools?: readonly RelatedTool[];
  faqs: readonly FaqItem[];
};

export const TOOL_SEO_CONTENT: Record<string, ToolSeoEntry> = {
  "/heic-to-jpeg": {
    "heading": "Private HEIC to JPEG conversion",
    "intro": "Convert HEIC and HEIF photos from iPhone and other devices into widely compatible JPEG images without sending the photo to a remote conversion service.",
    "detail": "Lumeo performs supported HEIC decoding in the browser. You can review the selected photos, convert a batch, and download the resulting JPEG files while keeping the original files on your device.",
    "capabilities": [
      "Convert HEIC and HEIF photos to JPEG",
      "Handle multiple photos in one browser session",
      "Keep supported conversion local to the browser"
    ],
    "steps": [
      "Add one or more HEIC or HEIF photos from your device.",
      "Review the selected photos and start the browser-based conversion.",
      "Download the new JPEG files while keeping the original HEIC files unchanged."
    ],
    "relatedTools": [
      {
        "href": "/pdf/jpg-to-pdf",
        "label": "Convert JPG images to PDF"
      },
      {
        "href": "/pdf/pdf-to-jpg",
        "label": "Convert PDF pages to JPG"
      }
    ],
    "faqs": [
      {
        "question": "Are HEIC photos uploaded?",
        "answer": "No. Supported HEIC to JPEG conversion runs in your browser, so the selected photos are not uploaded for conversion."
      },
      {
        "question": "Does conversion replace my original photo?",
        "answer": "No. Lumeo creates a new JPEG download. The HEIC or HEIF file on your device remains unchanged."
      }
    ]
  },
  "/pdf/merge": {
    "heading": "Merge and combine PDF files in your browser",
    "intro": "Merge PDF combines multiple PDF files into one document in a browser-first workflow. Add the files, arrange their order, choose the output behavior, and create one final PDF.",
    "detail": "The merge workspace is designed for reports, statements, applications, scanned documents, and other files that need to become one ordered PDF. Supported processing stays on your device.",
    "capabilities": [
      "Reorder PDFs before combining them",
      "Preserve or normalize page sizing",
      "Create one downloadable merged PDF"
    ],
    "steps": [
      "Add two or more PDF files to the merge workspace.",
      "Arrange the PDFs in the order you want them combined.",
      "Choose the output behavior, merge the files, and download the result."
    ],
    "relatedTools": [
      {
        "href": "/pdf/split",
        "label": "Split PDF into separate files"
      },
      {
        "href": "/pdf/organize",
        "label": "Organize PDF pages"
      },
      {
        "href": "/pdf/compress",
        "label": "Compress the merged PDF"
      }
    ],
    "faqs": [
      {
        "question": "Can I change the file order before merging?",
        "answer": "Yes. Arrange the PDFs in the order you want before creating the merged document."
      },
      {
        "question": "Are merged PDFs uploaded to a server?",
        "answer": "No. Supported Merge PDF processing runs in the browser and keeps the selected documents on your device."
      }
    ]
  },
  "/pdf/split": {
    "heading": "Split PDF, extract pages, or remove pages",
    "intro": "Split PDF creates smaller documents from one PDF. You can extract selected pages, split by ranges, create separate files, or remove pages you do not need.",
    "detail": "Use it when a long document needs to be shared in sections, when only a few pages are required, or when unwanted pages should be excluded from the final copy.",
    "capabilities": [
      "Extract selected pages or page ranges",
      "Create multiple smaller PDF files",
      "Remove pages while preserving the original file"
    ],
    "steps": [
      "Add the PDF you want to split.",
      "Choose a split method, selected pages, or page ranges.",
      "Create and download the smaller PDF file or files."
    ],
    "relatedTools": [
      {
        "href": "/pdf/merge",
        "label": "Merge PDF files"
      },
      {
        "href": "/pdf/organize",
        "label": "Organize PDF pages"
      },
      {
        "href": "/pdf/crop",
        "label": "Crop PDF pages"
      }
    ],
    "faqs": [
      {
        "question": "Can I extract only selected pages?",
        "answer": "Yes. Choose the pages or ranges you need and Lumeo creates a new PDF from those pages."
      },
      {
        "question": "Does splitting alter my original PDF?",
        "answer": "No. The original file remains unchanged; the split or extracted documents are new downloads."
      }
    ]
  },
  "/pdf/compress": {
    "heading": "Compress PDF and reduce file size with clear quality controls",
    "intro": "Compress PDF helps make a document easier to email, upload, or store by reducing its file size while keeping the result reviewable before you replace the original.",
    "detail": "Compression results depend on the document. Image-heavy PDFs can often shrink more than text-only or already optimized files, so Lumeo reports the actual result rather than promising a fixed reduction.",
    "capabilities": [
      "Choose an appropriate compression profile",
      "Compare the resulting file with the original",
      "Keep browser-first processing for supported PDFs"
    ],
    "steps": [
      "Add the PDF you want to make smaller.",
      "Choose a compression profile or supported target.",
      "Compare the result with the original, then download the version you prefer."
    ],
    "relatedTools": [
      {
        "href": "/pdf/merge",
        "label": "Merge PDF files"
      },
      {
        "href": "/pdf/split",
        "label": "Split PDF pages"
      },
      {
        "href": "/pdf/word-to-pdf",
        "label": "Convert Word to PDF"
      }
    ],
    "faqs": [
      {
        "question": "Will every PDF become much smaller?",
        "answer": "No. Already optimized or mostly text-based PDFs may have limited savings, while image-heavy documents can often be reduced more."
      },
      {
        "question": "Can compression affect quality?",
        "answer": "Yes. Stronger compression can reduce rendering detail, so review the downloaded result before replacing an important original."
      }
    ]
  },
  "/pdf/jpg-to-pdf": {
    "heading": "Convert JPG and images to PDF in your browser",
    "intro": "JPG to PDF is an image-to-PDF converter for JPG, PNG, and WebP files. Combine one or multiple images into a PDF, reorder them, choose page settings, and generate a clean download.",
    "detail": "This is useful for scanned pages, receipts, photographed documents, assignments, and other image sets that need to become a single shareable file.",
    "capabilities": [
      "Mix JPG, PNG, and WebP images",
      "Reorder images before PDF creation",
      "Control page size and orientation"
    ],
    "steps": [
      "Add one or more JPG, PNG, or WebP images.",
      "Reorder the images and choose the page size and orientation.",
      "Create the PDF and download the combined document."
    ],
    "relatedTools": [
      {
        "href": "/pdf/pdf-to-jpg",
        "label": "Convert PDF to JPG"
      },
      {
        "href": "/pdf/compress",
        "label": "Compress PDF"
      },
      {
        "href": "/pdf/merge",
        "label": "Merge PDF files"
      }
    ],
    "faqs": [
      {
        "question": "Can I mix different image formats?",
        "answer": "Yes. Supported JPG, PNG, and WebP images can be combined in the same PDF."
      },
      {
        "question": "Are the images uploaded?",
        "answer": "No. Supported image-to-PDF processing runs directly in your browser."
      }
    ]
  },
  "/pdf/pdf-to-jpg": {
    "heading": "Convert PDF pages to JPG or other image files",
    "intro": "PDF to JPG renders selected PDF pages as JPG, PNG, or WebP images. Choose the pages and image settings you need, then download individual images or a grouped ZIP when appropriate.",
    "detail": "The tool is useful for previews, slide images, document thumbnails, and workflows where a PDF page needs to be used as a standard image.",
    "capabilities": [
      "Select specific PDF pages for export",
      "Choose JPG, PNG, or WebP output",
      "Adjust image quality and rendering resolution"
    ],
    "steps": [
      "Add the PDF whose pages you want to convert.",
      "Choose the pages, image format, quality, and rendering resolution.",
      "Export the images individually or download the grouped ZIP when available."
    ],
    "relatedTools": [
      {
        "href": "/pdf/jpg-to-pdf",
        "label": "Convert JPG to PDF"
      },
      {
        "href": "/pdf/crop",
        "label": "Crop PDF pages"
      },
      {
        "href": "/pdf/compress",
        "label": "Compress PDF"
      }
    ],
    "faqs": [
      {
        "question": "Can I export only some PDF pages?",
        "answer": "Yes. Select the page range you need before rendering the images."
      },
      {
        "question": "Does PDF to JPG create editable text?",
        "answer": "No. The result is an image representation of the page rather than an editable document."
      }
    ]
  },
  "/pdf/sign": {
    "heading": "Add a signature or initials to a PDF",
    "intro": "Sign PDF lets you draw or type a signature, place it on a PDF page, resize it, and position it before exporting a new signed copy.",
    "detail": "It is intended for straightforward visual signing workflows. It does not provide a regulated electronic-signature audit trail or identity-verification service.",
    "capabilities": [
      "Draw or type a signature",
      "Place and resize signatures or initials",
      "Keep supported signing work in the browser"
    ],
    "steps": [
      "Add the PDF you want to sign.",
      "Draw or type a signature or initials, then place and size it on the correct page.",
      "Review the signed copy and export a new PDF when the placement is correct."
    ],
    "relatedTools": [
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/watermark",
        "label": "Add a PDF watermark"
      },
      {
        "href": "/pdf/page-numbers",
        "label": "Add PDF page numbers"
      }
    ],
    "faqs": [
      {
        "question": "Is my signature stored by Lumeo?",
        "answer": "No. Signatures are created and applied in the browser for the current session."
      },
      {
        "question": "Is this a certificate-based digital signature?",
        "answer": "No. This tool places a visual signature or initials; it is not a certificate-backed digital-signature service."
      }
    ]
  },
  "/pdf/organize": {
    "heading": "Reorder, rotate, duplicate, or remove PDF pages",
    "intro": "Organize PDF changes the page structure of one document. Reorder pages, rotate them, duplicate a page, or remove pages before exporting a new PDF.",
    "detail": "Use it when the document is already one PDF but its page order or page selection needs correction. The original file remains unchanged on your device.",
    "capabilities": [
      "Drag pages into a new order",
      "Rotate or duplicate individual pages",
      "Remove unwanted pages before export"
    ],
    "relatedTools": [
      {
        "href": "/pdf/crop",
        "label": "Crop PDF pages"
      },
      {
        "href": "/pdf/page-numbers",
        "label": "Add PDF page numbers"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      }
    ],
    "faqs": [
      {
        "question": "Can I undo page changes before exporting?",
        "answer": "Yes. Workspace history lets you reverse supported page operations before you finish the PDF."
      },
      {
        "question": "Does organizing overwrite the original PDF?",
        "answer": "No. Lumeo exports a new PDF; the source file on your device is unchanged."
      }
    ]
  },
  "/pdf/extract-text": {
    "heading": "Extract selectable text from a PDF",
    "intro": "Extract Text reads the text layer already present in a PDF and lets you search, copy, or export that text without manually retyping the document.",
    "detail": "It works best with digitally generated PDFs or scanned PDFs that already contain OCR text. A scan with no text layer cannot be converted into searchable text by this specific tool.",
    "capabilities": [
      "Extract text from selected PDF pages",
      "Search the extracted text in the browser",
      "Export supported text results as TXT, JSON, or CSV"
    ],
    "relatedTools": [
      {
        "href": "/pdf/pdf-to-word",
        "label": "Convert PDF to Word"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/word-to-pdf",
        "label": "Convert Word to PDF"
      }
    ],
    "faqs": [
      {
        "question": "Does Extract Text OCR a scanned page?",
        "answer": "Not by itself. A scanned PDF needs an existing OCR text layer for this tool to extract selectable text."
      },
      {
        "question": "Can I extract only a page range?",
        "answer": "Yes. Choose the pages you need instead of processing the entire document."
      }
    ]
  },
  "/pdf/edit": {
    "heading": "Online PDF editor for text and annotations",
    "intro": "Use Lumeo as a private online PDF editor to edit supported native PDF text and add text, drawing, shapes, and visual whiteout without sending the document to a remote editing service.",
    "detail": "Lumeo preserves the existing PDF editing architecture and exposes editing capability only when the document content can be handled reliably. Unsupported or invisible scan text remains protected from unsafe edits.",
    "capabilities": [
      "Edit supported native PDF text",
      "Add text, drawing, shapes, and whiteout",
      "Use Workspace history to undo supported changes"
    ],
    "steps": [
      "Add the PDF you want to edit.",
      "Select supported native text or choose an annotation tool and make your changes.",
      "Review the result, use undo or redo when needed, and export the updated PDF."
    ],
    "relatedTools": [
      {
        "href": "/pdf/sign",
        "label": "Sign PDF"
      },
      {
        "href": "/pdf/watermark",
        "label": "Watermark PDF"
      },
      {
        "href": "/pdf/organize",
        "label": "Organize PDF pages"
      }
    ],
    "faqs": [
      {
        "question": "Does whiteout permanently redact underlying data?",
        "answer": "No. Whiteout is visual. For sensitive documents, use a true redaction workflow that removes the underlying content before sharing."
      },
      {
        "question": "Can every PDF text run be edited?",
        "answer": "No. Lumeo only enables native text editing when the PDF structure and font information are safe enough to preserve fidelity."
      }
    ]
  },
  "/pdf/watermark": {
    "heading": "Apply text or image watermarks to PDF pages",
    "intro": "Watermark PDF adds text or image marks across selected pages. Control placement, angle, opacity, and page scope before exporting the updated document.",
    "detail": "Use watermarks for draft labels, ownership marks, review status, branding, or other visible notices. PNG is recommended when an image watermark needs transparency.",
    "capabilities": [
      "Add text or image watermarks",
      "Control placement, opacity, and rotation",
      "Apply to all pages or selected page ranges"
    ],
    "steps": [
      "Add the PDF you want to watermark.",
      "Choose text or an image, then set placement, opacity, rotation, and page scope.",
      "Preview the result and export the watermarked PDF when it looks correct."
    ],
    "relatedTools": [
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/page-numbers",
        "label": "Add PDF page numbers"
      },
      {
        "href": "/pdf/header-footer",
        "label": "Add PDF headers or footers"
      }
    ],
    "faqs": [
      {
        "question": "Can I watermark only selected pages?",
        "answer": "Yes. Apply a watermark to all pages or restrict it to a supported custom range."
      },
      {
        "question": "Which image format is best for transparency?",
        "answer": "Use PNG when transparency is required. JPEG images do not contain an alpha transparency channel."
      }
    ]
  },
  "/pdf/crop": {
    "heading": "Crop PDF pages to the visible area you need",
    "intro": "Crop PDF changes the visible page bounds using a custom rectangle. Choose the crop area and apply it to the current page, selected pages, or the supported document scope.",
    "detail": "Cropping is useful for removing unwanted margins or focusing the visible page area. It is not a security redaction method because cropped content may still exist in the underlying PDF data.",
    "capabilities": [
      "Drag to define a crop rectangle",
      "Use supported aspect-ratio controls",
      "Apply the crop to selected PDF pages"
    ],
    "relatedTools": [
      {
        "href": "/pdf/organize",
        "label": "Organize PDF pages"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/pdf-to-jpg",
        "label": "Convert PDF to JPG"
      }
    ],
    "faqs": [
      {
        "question": "Does cropping permanently redact hidden content?",
        "answer": "No. Cropping changes page bounds and visibility; it should not be used as a substitute for permanent redaction."
      },
      {
        "question": "Can I crop more than one page?",
        "answer": "Yes. The tool can apply a selected crop area across supported page scopes."
      }
    ]
  },
  "/pdf/page-numbers": {
    "heading": "Add page numbers to a PDF",
    "intro": "Page Numbers places consistent numbering on selected PDF pages. Choose the style, position, starting value, and page range before generating the updated document.",
    "detail": "It is useful for reports, submissions, handouts, and long documents that need clear navigation. Preview pages with existing footer content to avoid visual overlap.",
    "capabilities": [
      "Choose numbering position and style",
      "Control the starting number",
      "Apply numbering to a selected page range"
    ],
    "steps": [
      "Add the PDF that needs page numbers.",
      "Choose the number style, position, starting value, and page range.",
      "Preview pages with existing footer content, then export the numbered PDF."
    ],
    "relatedTools": [
      {
        "href": "/pdf/header-footer",
        "label": "Add PDF headers or footers"
      },
      {
        "href": "/pdf/watermark",
        "label": "Add a PDF watermark"
      },
      {
        "href": "/pdf/organize",
        "label": "Organize PDF pages"
      }
    ],
    "faqs": [
      {
        "question": "Can numbering start from a custom value?",
        "answer": "Yes. Configure the starting number and the supported page range before applying it."
      },
      {
        "question": "Does numbering replace existing footer text?",
        "answer": "No. Page numbers are added to the page, so review pages that already contain footer content for overlap."
      }
    ]
  },
  "/pdf/header-footer": {
    "heading": "Add reusable headers or footers to PDF pages",
    "intro": "Header & Footer adds running text in a consistent page position across a selected range. Configure the content, placement, and page scope before exporting.",
    "detail": "Use it for document names, dates, reference labels, confidentiality notices, or other repeated text. Because the content is overlaid on the page, documents with tight margins should be reviewed before download.",
    "capabilities": [
      "Add running header or footer text",
      "Choose placement and supported page range",
      "Preview the result before final download"
    ],
    "relatedTools": [
      {
        "href": "/pdf/page-numbers",
        "label": "Add PDF page numbers"
      },
      {
        "href": "/pdf/watermark",
        "label": "Add a PDF watermark"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      }
    ],
    "faqs": [
      {
        "question": "Can I apply a header to only some pages?",
        "answer": "Yes. Choose the supported page range before applying the header or footer."
      },
      {
        "question": "Will existing page content move automatically?",
        "answer": "No. The header or footer is added over the page, so review documents with content close to the margins."
      }
    ]
  },
  "/pdf/word-to-pdf": {
    "heading": "Convert Word (DOCX or DOC) to PDF locally",
    "intro": "Word to PDF converts supported DOCX and DOC documents into PDF in the browser. It is designed to preserve text, layout, tables, images, and pagination as closely as the local conversion engine allows.",
    "detail": "Complex Word documents can still render differently from Microsoft Word, so review the generated PDF before relying on it for a final submission or print workflow.",
    "capabilities": [
      "Convert supported DOCX or DOC documents",
      "Keep conversion local for supported files",
      "Review the PDF before downloading it"
    ],
    "steps": [
      "Choose the DOCX or DOC file you want to convert.",
      "Pass the browser compatibility check and start the local conversion.",
      "Review the generated PDF, then download it when the layout looks right."
    ],
    "relatedTools": [
      {
        "href": "/pdf/pdf-to-word",
        "label": "Convert PDF to Word"
      },
      {
        "href": "/pdf/compress",
        "label": "Compress the converted PDF"
      },
      {
        "href": "/pdf/merge",
        "label": "Merge PDF files"
      }
    ],
    "faqs": [
      {
        "question": "Is my Word document uploaded?",
        "answer": "No. Supported Word to PDF conversion runs locally in your browser."
      },
      {
        "question": "Will complex formatting always be identical?",
        "answer": "Not always. Complex layouts, fonts, or advanced Word features can produce small rendering differences."
      }
    ]
  },
  "/pdf/pdf-to-word": {
    "heading": "Convert PDF to Word (DOCX) in your browser",
    "intro": "PDF to Word reconstructs PDF content into a DOCX file so text and layout can be edited in a word processor. The quality of reconstruction depends on the structure of the source PDF.",
    "detail": "Digitally generated PDFs usually provide more recoverable text and structure than scans or heavily designed documents. Complex pages may require layout-preserving fallbacks.",
    "capabilities": [
      "Reconstruct editable text where reliable",
      "Preserve page layout as closely as possible",
      "Run supported conversion locally in the browser"
    ],
    "steps": [
      "Choose the PDF you want to convert to Word.",
      "Run the local reconstruction so Lumeo can recover editable text and layout where reliable.",
      "Review the DOCX result and download it for editing in a compatible word processor."
    ],
    "relatedTools": [
      {
        "href": "/pdf/word-to-pdf",
        "label": "Convert Word to PDF"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/extract-text",
        "label": "Extract text from PDF"
      }
    ],
    "faqs": [
      {
        "question": "Will every PDF convert into perfect Word formatting?",
        "answer": "No. PDFs do not store the same document structure as Word, so complex layouts must be reconstructed."
      },
      {
        "question": "Are PDFs uploaded for conversion?",
        "answer": "No. Supported PDF to Word conversion runs locally in the browser."
      }
    ]
  },
  "/pdf/html-to-pdf": {
    "heading": "Render HTML and CSS into a PDF",
    "intro": "HTML to PDF turns pasted or typed HTML and CSS into a downloadable PDF. Preview the rendered content, configure page options, and generate the document directly in the browser.",
    "detail": "The renderer supports common HTML and CSS but cannot guarantee every browser layout or forced page-break rule will translate exactly into PDF pagination.",
    "capabilities": [
      "Convert HTML fragments or full documents",
      "Apply CSS and preview the rendered result",
      "Choose supported page size, orientation, and margins"
    ],
    "relatedTools": [
      {
        "href": "/pdf/word-to-pdf",
        "label": "Convert Word to PDF"
      },
      {
        "href": "/pdf/edit",
        "label": "Edit PDF online"
      },
      {
        "href": "/pdf/compress",
        "label": "Compress the generated PDF"
      }
    ],
    "faqs": [
      {
        "question": "Is pasted HTML sent to a server?",
        "answer": "No. Supported HTML to PDF rendering takes place in your browser."
      },
      {
        "question": "Are CSS page-break rules guaranteed?",
        "answer": "No. Page options are supported, but forced CSS page-break behavior can vary with the current renderer."
      }
    ]
  }
};

export const mergeFaqs: FaqItem[] = [
  {
    "question": "Are my PDF files uploaded to a server?",
    "answer": "No. Lumeo Merge PDF uses browser-first processing for supported files, so your documents stay on your device during the merge workflow."
  },
  {
    "question": "Can I change the PDF order before merging?",
    "answer": "Yes. You can drag and rearrange documents in the workspace before creating the merged PDF."
  },
  {
    "question": "Can Lumeo preserve the original PDF page sizes?",
    "answer": "Yes. Merge PDF includes output options for keeping original page sizes, matching the first PDF, or using smart A4 sizing."
  },
  {
    "question": "What happens to my files after download?",
    "answer": "Lumeo can clear the active workspace after download, and you can also manually start a new merge to remove the current files from the session."
  }
];

export const splitFaqs: FaqItem[] = [
  {
    "question": "Are my PDF files uploaded?",
    "answer": "No. Supported Split PDF processing takes place directly in your browser, keeping the document on your device."
  },
  {
    "question": "Can I extract only selected pages?",
    "answer": "Yes. Use Extract pages to create a new PDF containing only the pages you select."
  },
  {
    "question": "Can I remove pages from a PDF?",
    "answer": "Yes. The Remove pages method creates a new PDF without the selected pages."
  },
  {
    "question": "Can I split a PDF into multiple files?",
    "answer": "Yes. You can split by ranges, create one PDF per page, or create equal document chunks using Every N pages."
  },
  {
    "question": "Does Split PDF support range shortcuts?",
    "answer": "Yes. Supported range inputs include values such as 1-3, 1-3,5, end, all, odd, and even."
  }
];

export const compressFaqs: FaqItem[] = [
  {
    "question": "Are my PDF files uploaded?",
    "answer": "No. Supported compression processing takes place directly in your browser for this tool."
  },
  {
    "question": "Can every PDF be compressed significantly?",
    "answer": "No. Results depend on the document. Text-only or already optimised PDFs may have limited savings."
  },
  {
    "question": "Will compression reduce quality?",
    "answer": "Compression can reduce page rendering detail. Review the downloaded result before replacing the original."
  },
  {
    "question": "What happens if the compressed file is larger?",
    "answer": "Lumeo compares the actual result with the original and recommends keeping the original when compression does not provide a useful reduction."
  }
];

export const organizeFaqs: FaqItem[] = [
  {
    "question": "What's the difference between Split and Page Re-Order?",
    "answer": "Split produces separate files from one PDF. Page Re-Order changes the order, rotation, or count of pages inside a single PDF and gives back one file."
  },
  {
    "question": "Can I undo a reorder or delete before exporting?",
    "answer": "Yes. Changes only apply to the working copy in your browser tab -- reload the page to start over before you download."
  },
  {
    "question": "Does duplicating a page keep its rotation?",
    "answer": "Yes. A duplicated page carries over any rotation already applied to the original."
  }
];

export const jpgToPdfFaqs: FaqItem[] = [
  {
    "question": "Which image formats can I convert to PDF?",
    "answer": "JPG, PNG, and WEBP images are supported, and can be mixed in the same PDF."
  },
  {
    "question": "Can I reorder images before combining them?",
    "answer": "Yes. Drag images into the order you want before generating the PDF."
  },
  {
    "question": "Are my images uploaded to a server?",
    "answer": "No. Images are combined into a PDF directly in your browser."
  }
];

export const pdfToJpgFaqs: FaqItem[] = [
  {
    "question": "Can I export only some pages as images?",
    "answer": "Yes. Select the pages you want before exporting."
  },
  {
    "question": "What image formats can I export to?",
    "answer": "JPG, PNG, and WEBP are all supported, with adjustable quality and DPI."
  },
  {
    "question": "How do I download multiple exported pages at once?",
    "answer": "When more than one page is exported, Lumeo bundles them into a single ZIP download."
  }
];

export const extractTextFaqs: FaqItem[] = [
  {
    "question": "Does Extract Text work on scanned PDFs?",
    "answer": "Only if the PDF already has selectable text. Scanned pages without an OCR layer have no extractable text -- a searchable-scan tool is planned separately."
  },
  {
    "question": "Which export formats are supported?",
    "answer": "TXT, JSON, and CSV -- one page range or the full document, with per-page or copy-all options in the workspace itself."
  },
  {
    "question": "Can I extract only some pages?",
    "answer": "Yes. Enter a page range (e.g. 1-3,5) and only those pages are pulled into the preview and export."
  }
];

export const htmlToPdfFaqs: FaqItem[] = [
  {
    "question": "Can I paste a full HTML document?",
    "answer": "Yes. Paste a complete document or a fragment -- styles are applied either way, and the result is sanitized before rendering."
  },
  {
    "question": "Does it support CSS page breaks?",
    "answer": "Page size, orientation, and margins are configurable, but forced CSS page-break rules are not guaranteed to be honored by the current renderer."
  },
  {
    "question": "Is my pasted HTML uploaded anywhere?",
    "answer": "No. It's rendered and converted to PDF entirely in your browser."
  }
];

export const editPdfFaqs: FaqItem[] = [
  {
    "question": "Does whiteout actually remove the underlying content?",
    "answer": "No -- whiteout in Edit PDF hides content visually in the exported PDF, it does not strip the underlying text or image data. For documents with legal or compliance requirements, verify the underlying content is also removed before sharing."
  },
  {
    "question": "Can I resize a shape or text box after placing it?",
    "answer": "Yes. Select it and drag the corner handle (or either endpoint, for a line) to resize. Freehand ink strokes can be moved and deleted, but not resized."
  },
  {
    "question": "Can I edit an existing signature or reorganize pages with this tool?",
    "answer": "No -- use Sign PDF for signatures and Page Re-Order for rotating, reordering, or deleting pages. Edit PDF focuses on adding text, drawing, shapes, and whiteout boxes."
  }
];

export const watermarkFaqs: FaqItem[] = [
  {
    "question": "Are my PDF files uploaded to a server?",
    "answer": "No. Lumeo Watermark PDF uses browser-first processing, so your document stays on your device."
  },
  {
    "question": "Can I use an image as a watermark, not just text?",
    "answer": "Yes. Choose a PNG or JPG from your device. PNG transparency is preserved in the exported PDF; JPG watermarks are always opaque, since the JPG format itself has no transparency channel."
  },
  {
    "question": "Can I apply the watermark to only some pages?",
    "answer": "Yes -- choose all pages, first page only, odd pages, even pages, or a custom range like 1,3,5-8."
  },
  {
    "question": "Will the watermark stay upright on a rotated page?",
    "answer": "Yes. Lumeo detects each page's own rotation and composes it with your chosen watermark angle, so text and images render upright and correctly placed regardless of page rotation."
  }
];

export const signFaqs: FaqItem[] = [
  {
    "question": "Is my signature stored anywhere?",
    "answer": "No. Signatures are drawn or typed in your browser and applied directly to the downloaded file."
  },
  {
    "question": "Can I resize or reposition a signature after placing it?",
    "answer": "Yes, before you finish -- drag to reposition and use the resize handles to scale it on the page."
  }
];

export const wordToPdfFaqs: FaqItem[] = [
  {
    "question": "Is Word to PDF conversion private?",
    "answer": "Processed locally in your browser. Your Word document is not uploaded for conversion."
  },
  {
    "question": "Does it preserve formatting?",
    "answer": "Lumeo preserves layout, fonts, tables, images, and pagination as closely as the local Office engine allows. Highly complex documents can still have small layout differences."
  }
];

export const pdfToWordFaqs: FaqItem[] = [
  {
    "question": "Is PDF to Word conversion private?",
    "answer": "Processed locally in your browser. Your PDF is not uploaded for conversion."
  },
  {
    "question": "Will my PDF's layout and tables convert cleanly?",
    "answer": "Lumeo reconstructs editable text and page layout as closely as possible. Complex layouts and scanned pages can use a layout-preserving image fallback where reliable editable structure is unavailable."
  }
];

export const privacyFaqs: FaqItem[] = [
  {
    "question": "What does browser-first mean?",
    "answer": "Browser-first means supported PDF work happens on your device in the browser instead of requiring a server upload."
  },
  {
    "question": "Do I need an account for PDF tools?",
    "answer": "No. The public PDF workspaces are designed for simple document tasks without unnecessary sign-in."
  }
];

