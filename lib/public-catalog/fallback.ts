import { HOMEPAGE_FALLBACK_SLUGS, registryPublicTools } from "@/lib/tools/registry";
import { markCatalogUnavailable } from "@/lib/public-catalog/unavailable";
import type {
  PublicCatalogResult,
  PublicHomepageTool,
  PublicPdfTool,
  PublicToolCategory,
} from "@/lib/public-catalog/types";

// Signature Registry Phase 1a: the static tool listing (names, routes,
// categories, order) is derived from lib/tools/registry.ts exactly once.
// Values are identical to the pre-registry fallback copies, proven by
// tests/tool-registry-equivalence.test.ts.
const fallbackOrder = HOMEPAGE_FALLBACK_SLUGS;

// Static registry listing used ONLY to name the tools in the fail-closed
// unavailable state (see unavailable.ts). Its enabled/active values must
// never reach a public surface directly: getUnavailablePublicCatalog()
// passes every entry through markCatalogUnavailable() first.
function getRegistryPublicTools(): PublicPdfTool[] {
  return registryPublicTools();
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
