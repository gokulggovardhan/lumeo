import Link from "next/link";
import { TOOL_SEO_CONTENT } from "@/lib/tools/registry-content";

// Signature Registry Phase 1a: below-tool SEO copy lives in
// lib/tools/registry-content.ts (verbatim, golden-checked); markup and
// classes here are unchanged.
export function ToolSeoContent({ route }: { route: string }) {
  const content = TOOL_SEO_CONTENT[route];
  if (!content) return null;

  const headingId = `tool-seo-${route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")}`;

  return (
    <section
      aria-labelledby={headingId}
      className="mx-auto mt-10 max-w-[980px] rounded-[var(--radius-2xl)] border border-[var(--border-hairline)] bg-[var(--surface-raised)] p-5 shadow-[var(--v2-elevation-1)] sm:mt-12 sm:p-6"
    >
      <h2
        id={headingId}
        className="font-serif text-xl font-semibold text-[var(--text-primary)] sm:text-2xl"
      >
        {content.heading}
      </h2>
      <div className="mt-3 grid gap-3 text-sm leading-6 text-[var(--text-secondary)]">
        <p>{content.intro}</p>
        <p>{content.detail}</p>
      </div>

      <h3 className="mt-5 text-sm font-extrabold text-[var(--text-primary)]">
        What you can do
      </h3>
      <ul className="mt-2 grid gap-2 text-sm text-[var(--text-secondary)] sm:grid-cols-3">
        {content.capabilities.map((item) => (
          <li
            key={item}
            className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.025)] px-3 py-2.5"
          >
            {item}
          </li>
        ))}
      </ul>

      {content.steps?.length ? (
        <div className="mt-5">
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
            How to use this tool
          </h3>
          <ol className="mt-2 grid gap-2 text-sm leading-6 text-[var(--text-secondary)]">
            {content.steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="font-extrabold tabular-nums text-[var(--text-accent)]"
                >
                  {index + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="mt-5">
        <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
          Common questions
        </h3>
        <div className="mt-2 grid gap-2">
          {content.faqs.map((faq) => (
            <details
              key={faq.question}
              className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.025)] px-3 py-2.5"
            >
              <summary className="lumeo-focus-ring cursor-pointer rounded-[var(--radius-sm)] text-sm font-bold text-[var(--text-primary)]">
                {faq.question}
              </summary>
              <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </div>

      {content.relatedTools?.length ? (
        <nav aria-label="Related PDF tools" className="mt-5">
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
            Related tools
          </h3>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {content.relatedTools.map((tool) => (
              <Link
                key={tool.href}
                className="font-bold text-[var(--text-accent)] hover:underline"
                href={tool.href}
              >
                {tool.label}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}

      <nav
        aria-label="Related PDF help"
        className="mt-5 flex flex-wrap gap-x-4 gap-y-2 border-t border-[var(--border-hairline)] pt-4 text-sm"
      >
        <Link className="font-bold text-[var(--text-accent)] hover:underline" href="/pdf-tools">
          All PDF tools
        </Link>
        <Link className="font-bold text-[var(--text-accent)] hover:underline" href="/guides">
          PDF guides
        </Link>
        <Link className="font-bold text-[var(--text-accent)] hover:underline" href="/pdf">
          PDF Workspace
        </Link>
      </nav>
    </section>
  );
}
