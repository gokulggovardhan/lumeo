import { pdfToolDefinitions } from "@/lib/tools/registry";

export type PdfToolStatus = "live" | "coming-next" | "planned";

export type PdfToolSlug =
  | "merge"
  | "split"
  | "compress"
  | "jpg-to-pdf"
  | "pdf-to-jpg"
  | "sign"
  | "word-to-pdf"
  | "pdf-to-word"
  | "organize"
  | "html-to-pdf"
  | "extract-text"
  | "edit"
  | "watermark";

export type PdfToolDefinition = {
  slug: PdfToolSlug;
  title: string;
  shortTitle: string;
  description: string;
  route: string;
  status: PdfToolStatus;
  browserNote: string;
  engineNote: string;
  accepted: string;
  bullets: string[];
};

// Signature Registry Phase 1a: definitions are derived from
// lib/tools/registry.ts (identical values, golden-checked); this module
// remains as the historical import surface for existing consumers.
export const pdfTools: PdfToolDefinition[] = pdfToolDefinitions() as PdfToolDefinition[];

export function getPdfTool(slug: PdfToolSlug) {
  const tool = pdfTools.find((item) => item.slug === slug);

  if (!tool) {
    throw new Error(`Unknown PDF tool: ${slug}`);
  }

  return tool;
}

export function getStatusLabel(status: PdfToolStatus) {
  if (status === "live") return "Live";
  if (status === "coming-next") return "Coming next";
  return "Planned";
}
