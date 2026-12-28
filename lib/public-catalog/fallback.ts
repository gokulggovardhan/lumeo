import { pdfTools } from "@/components/pdf/PdfToolRegistry";
import { markCatalogUnavailable } from "@/lib/public-catalog/unavailable";
import type {
  PublicCatalogResult,
  PublicHomepageTool,
  PublicPdfTool,
  PublicToolCategory,
  PublicToolStatus,
} from "@/lib/public-catalog/types";

function toPublicStatus(status: string): PublicToolStatus {
  return status === "live" ? "active" : "coming_soon";
}

const categoryMap: Record<string, Omit<PublicToolCategory, "tools">> = {
  "organize-pdf": {
    slug: "organize-pdf",
    name: "Organize PDF",
    description: "Arrange, merge, split, and prepare document structure.",
    sortOrder: 10,
  },
  "optimize-pdf": {
    slug: "optimize-pdf",
    name: "Optimize PDF",
    description: "Reduce weight and prepare files for sharing.",
    sortOrder: 20,
  },
  "convert-to-pdf": {
    slug: "convert-to-pdf",
    name: "Convert to PDF",
    description: "Turn source files into polished PDFs.",
    sortOrder: 30,
  },
  "convert-from-pdf": {
    slug: "convert-from-pdf",
    name: "Convert from PDF",
    description: "Export PDF pages into practical formats.",
    sortOrder: 40,
  },
  "edit-pdf": {
    slug: "edit-pdf",
    name: "Edit & Sign",
    description: "Edit, sign, and add page details to PDF documents.",
    sortOrder: 50,
  },
  "image-tools": {
    slug: "image-tools",
    name: "Image Tools",
    description: "Convert and prepare image files in your browser.",
    sortOrder: 60,
  },
};

const toolCategory: Record<string, string> = {
  merge: "organize-pdf",
  split: "organize-pdf",
  reorder: "organize-pdf",
  compress: "optimize-pdf",
  "jpg-to-pdf": "convert-to-pdf",
  "word-to-pdf": "convert-to-pdf",
  "html-to-pdf": "convert-to-pdf",
  "heic-to-jpeg": "image-tools",
  "pdf-to-jpg": "convert-from-pdf",
  "pdf-to-word": "convert-from-pdf",
  "extract-text": "convert-from-pdf",
  sign: "edit-pdf",
  edit: "edit-pdf",
  watermark: "edit-pdf",
  crop: "edit-pdf",
  "page-numbers": "edit-pdf",
  "header-footer": "edit-pdf",
};

const fallbackOrder = ["merge", "split", "compress", "jpg-to-pdf", "pdf-to-jpg"];

const supplementalFallbackTools = [
  {
    slug: "crop",
    title: "Crop PDF",
    description: "Crop PDF pages to a custom rectangle.",
    route: "/pdf/crop",
  },
  {
    slug: "page-numbers",
    title: "Page Numbers",
    description: "Add page numbers to a PDF.",
    route: "/pdf/page-numbers",
  },
  {
    slug: "header-footer",
    title: "Header & Footer",
    description: "Add a header and footer to a PDF.",
    route: "/pdf/header-footer",
  },
  {
    slug: "heic-to-jpeg",
    title: "HEIC to JPEG",
    description: "Convert iPhone HEIC photos to high-quality JPEG in your browser.",
    route: "/heic-to-jpeg",
  },
] as const;

// Static registry listing used ONLY to name the tools in the fail-closed
// unavailable state (see unavailable.ts). Its enabled/active values must
// never reach a public surface directly: getUnavailablePublicCatalog()
// passes every entry through markCatalogUnavailable() first.
function getRegistryPublicTools(): PublicPdfTool[] {
  const localTools = pdfTools.map((tool) => ({
    slug: tool.slug === "organize" ? "reorder" : tool.slug,
    title: tool.title,
    description: tool.description,
    route: tool.route,
    status: toPublicStatus(tool.status),
  }));
  const tools = [
    ...localTools,
    ...supplementalFallbackTools.map((tool) => ({ ...tool, status: "active" as const })),
  ];

  return tools.map((tool, index) => {
    const category = categoryMap[toolCategory[tool.slug] ?? "edit-pdf"];
    return {
      toolSlug: tool.slug,
      toolName: tool.title,
      shortDescription: tool.description,
      route: tool.route,
      iconKey: tool.slug,
      status: tool.status,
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

export function groupPublicTools(tools: PublicPdfTool[]): PublicToolCategory[] {
  const groups = new Map<string, PublicToolCategory>();

  for (const tool of tools) {
    const slug = tool.categorySlug ?? "uncategorized";
    const existing = groups.get(slug);
    if (existing) {
      existing.tools.push(tool);
      continue;
    }

    groups.set(slug, {
      slug,
      name: tool.categoryName || "PDF Tools",
      description: tool.categoryDescription,
      sortOrder: tool.categorySortOrder,
      tools: [tool],
    });
  }

  for (const group of groups.values()) {
    group.tools.sort((a, b) => a.toolName.localeCompare(b.toolName));
  }

  return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
}

// Test-fixture catalog (CI conversion corpus only): the registry listing
// with tools usable, for environments with no Supabase catalog at all.
// data.ts serves this ONLY when LUMEO_CATALOG_FIXTURE=1 AND NODE_ENV is not
// production, so it can never resurrect admin-disabled tools in production;
// the production error path remains getUnavailablePublicCatalog() above.
export function getFixturePublicCatalog(): PublicCatalogResult {
  const tools = getRegistryPublicTools();
  return {
    tools,
    categories: groupPublicTools(tools),
    source: "fixture",
  };
}

export function getFixtureHomepageTools(): PublicHomepageTool[] {
  const tools = getRegistryPublicTools();
  return fallbackOrder.map((slug, index) => {
    const tool = tools.find((candidate) => candidate.toolSlug === slug);
    if (!tool) throw new Error(`Missing fixture homepage tool: ${slug}`);
    return {
      slotNumber: index + 1,
      toolSlug: tool.toolSlug,
      toolName: tool.toolName,
      shortDescription: tool.shortDescription,
      route: tool.route,
      iconKey: tool.iconKey,
      status: tool.status,
    };
  });
}

export function getUnavailablePublicCatalog(): PublicCatalogResult {
  const tools = markCatalogUnavailable(getRegistryPublicTools());
  return {
    tools,
    categories: groupPublicTools(tools),
    source: "unavailable",
  };
}

export function getUnavailableHomepageTools(): PublicHomepageTool[] {
  const tools = markCatalogUnavailable(getRegistryPublicTools());
  return fallbackOrder.map((slug, index) => {
    const tool = tools.find((candidate) => candidate.toolSlug === slug);
    if (!tool) throw new Error(`Missing fallback homepage tool: ${slug}`);
    return {
      slotNumber: index + 1,
      toolSlug: tool.toolSlug,
      toolName: tool.toolName,
      shortDescription: tool.shortDescription,
      route: tool.route,
      iconKey: tool.iconKey,
      status: tool.status,
    };
  });
}
