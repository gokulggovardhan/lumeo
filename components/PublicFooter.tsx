// components/PublicFooter.tsx

import Image from "next/image";
import Link from "next/link";
import { BrandLockup } from "@/components/BrandMark";
import { L2PublicFooter } from "@/components/ui/Aura";
import { FOOTER_TOOL_LINKS } from "@/lib/tools/registry";

const footerGroups = [
  {
    title: "PDF Tools",
    // Signature Registry Phase 1a: tool links derive from
    // lib/tools/registry.ts (same links, same order, golden-checked).
    links: [...FOOTER_TOOL_LINKS, { label: "All PDF Tools", href: "/pdf-tools" }],
  },
  {
    title: "Company",
    links: [
      { label: "Guides", href: "/guides" },
      { label: "About", href: "/about" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Security", href: "/security" },
      { label: "Terms", href: "/terms" },
      { label: "Accessibility", href: "/accessibility" },
    ],
  },
];

export default function PublicFooter() {
  const year = new Date().getFullYear();

  return (
    <L2PublicFooter className="aura-public-footer bg-[linear-gradient(180deg,rgba(32,36,31,0.72),rgba(17,19,16,0.96))] px-5 text-sm text-[var(--text-muted)] shadow-[inset_0_1px_0_rgba(255,253,248,0.07)] sm:px-8">
      <div className="mx-auto grid max-w-[1160px] gap-8 py-9 md:grid-cols-[1.15fr_2fr]">
        <div>
          <BrandLockup markSize="h-10 w-10" />
          <p className="mt-4 max-w-sm text-sm leading-6 text-[var(--text-secondary)]">
            A focused, browser-first workspace for private PDF and document work.
          </p>
          <p className="mt-3 text-xs font-bold text-[var(--text-accent)]">
            Private by design · Clear file handling
          </p>
        </div>
        <nav aria-label="Footer navigation" className="grid gap-6 sm:grid-cols-3">
          {footerGroups.map((group) => (
            <div key={group.title}>
              <p className="text-sm font-black text-[var(--text-primary)]">
                {group.title}
              </p>
              <ul className="mt-3 grid gap-2">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="rounded-[var(--radius-sm)] text-sm font-bold text-[var(--text-muted)] transition hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--champagne-rgb),0.18)]"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex flex-col items-center gap-3 border-t border-[var(--border-hairline)] pt-5 text-xs text-[var(--text-muted)] sm:flex-row sm:justify-between md:col-span-2">
          <p>&copy; {year} Lumeo PDF Workspace</p>
          <Image
            src="/brand/protected-by-cloudflare.png"
            alt="Protected by Cloudflare"
            width={761}
            height={264}
            className="h-auto w-40 max-w-full"
            unoptimized
          />
        </div>
      </div>
    </L2PublicFooter>
  );
}
