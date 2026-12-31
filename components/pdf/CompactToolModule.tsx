import Link from "next/link";

// Compact essential module pilot (2026-12-31): three non-protected tools
// only. Merge and Split are excluded entirely and keep ToolSeoContent,
// as do the other 14 tools in this pilot. Data is co-located until the
// V2 registry phase; the guard test in tests/compact-tool-module.test.ts
// enforces the word, link and schema-visible budgets below.

type CompactRelatedTool = { href: string; label: string };

type CompactToolModuleData = {
  heading: string;
  paragraph: string;
  facts: readonly string[];
  faq: { question: string; answer: string } | null;
  related: readonly CompactRelatedTool[];
};

export const COMPACT_TOOL_MODULES: Record<string, CompactToolModuleData> = {
  "/pdf/pdf-to-word": {
    heading: "PDF to Word, privately",
    paragraph:
      "Turn a PDF into an editable Word (.docx) file, reconstructing text and layout where the source structure allows. Complex or scanned pages may need tidying after conversion.",
    facts: [
      "Runs in your browser",
      "Your PDF stays on your device",
      "Output: editable .docx",
    ],
    faq: {
      question: "Will formatting match exactly?",
      answer:
        "Not always. PDFs store pages, not Word structure, so complex layouts are reconstructed and should be reviewed.",
    },
    related: [
      { href: "/pdf/word-to-pdf", label: "Word to PDF" },
      { href: "/pdf/edit", label: "Edit PDF" },
      { href: "/pdf/extract-text", label: "Extract Text" },
      { href: "/pdf/compress", label: "Compress PDF" },
    ],
  },
  "/pdf/crop": {
    heading: "Crop PDF pages",
    paragraph:
      "Drag a custom rectangle to trim a PDF's visible page area, applied to current, selected, or all pages.",
    facts: [
      "No upload — runs in your browser",
      "Aspect-ratio presets included",
      "Cropping is not redaction — hidden content may remain in the file",
    ],
    faq: null,
    related: [
      { href: "/pdf/organize", label: "Organize PDF" },
      { href: "/pdf/watermark", label: "Watermark PDF" },
      { href: "/pdf/page-numbers", label: "Page Numbers" },
      { href: "/pdf/edit", label: "Edit PDF" },
    ],
  },
  "/heic-to-jpeg": {
    heading: "HEIC to JPEG, privately",
    paragraph:
      "Convert iPhone HEIC and HEIF photos to widely compatible JPEG images, one or in a batch, while your originals stay unchanged.",
    facts: [
      "Input: HEIC and HEIF",
      "Output: JPEG",
      "No upload — runs in your browser",
    ],
    faq: null,
    related: [
      { href: "/pdf/jpg-to-pdf", label: "JPG to PDF" },
      { href: "/pdf/pdf-to-jpg", label: "PDF to JPG" },
      { href: "/pdf/compress", label: "Compress PDF" },
    ],
  },
};

export function CompactToolModule({ route }: { route: string }) {
  const content = COMPACT_TOOL_MODULES[route];
  if (!content) return null;

  const headingId = `compact-tool-${route
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")}`;

  return (
    <section
      aria-labelledby={headingId}
      data-testid="compact-tool-module"
      className="mx-auto mt-10 max-w-[980px] border-t border-[var(--border-hairline)] pt-5 sm:mt-12 sm:pt-6"
    >
      <h2
        id={headingId}
        className="font-serif text-xl font-semibold text-[var(--text-primary)] sm:text-2xl"
      >
        {content.heading}
      </h2>
      <p className="mt-2 max-w-[68ch] text-sm leading-6 text-[var(--text-secondary)]">
        {content.paragraph}
      </p>

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-[var(--text-secondary)]">
        {content.facts.map((fact) => (
          <li key={fact} className="flex items-center gap-2">
            <span className="h-1 w-1 shrink-0 rounded-full bg-[var(--text-accent)]" />
            <span>{fact}</span>
          </li>
        ))}
      </ul>

      {content.faq ? (
        <details className="group mt-2">
          <summary className="lumeo-focus-ring flex min-h-[44px] cursor-pointer list-none items-center gap-3 rounded-[var(--radius-sm)] text-sm font-bold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
            <span>{content.faq.question}</span>
            <span className="ml-auto h-2 w-2 shrink-0 rotate-45 border-b-2 border-r-2 border-[var(--text-accent)] group-open:-rotate-[135deg]" />
          </summary>
          <p className="max-w-[68ch] pb-1 text-sm leading-6 text-[var(--text-secondary)]">
            {content.faq.answer}
          </p>
        </details>
      ) : null}

      <nav
        aria-label="Related tools and guides"
        data-testid="compact-related"
        className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--border-hairline)] pt-2 text-sm"
      >
        {content.related.map((tool) => (
          <Link
            key={tool.href}
            className="lumeo-focus-ring inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] font-bold text-[var(--text-accent)] hover:underline"
            href={tool.href}
          >
            {tool.label}
          </Link>
        ))}
        <Link
          className="lumeo-focus-ring inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] font-bold text-[var(--text-accent)] hover:underline sm:ml-auto"
          href="/guides"
        >
          PDF guides
        </Link>
      </nav>
    </section>
  );
}
