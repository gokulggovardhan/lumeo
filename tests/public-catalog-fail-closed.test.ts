import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CATALOG_UNAVAILABLE_MESSAGE,
  markCatalogUnavailable,
} from "../lib/public-catalog/unavailable.ts";
import { resolveEffectivePublicToolState } from "../lib/tools/public-state.ts";
import type { PublicPdfTool } from "../lib/public-catalog/types.ts";

function tool(toolSlug: string, status: PublicPdfTool["status"]): PublicPdfTool {
  return {
    toolSlug,
    toolName: toolSlug,
    shortDescription: toolSlug,
    route: `/pdf/${toolSlug}`,
    iconKey: toolSlug,
    status,
    isEnabled: true,
    maintenanceMessage: null,
    categorySlug: "organize-pdf",
    categoryName: "Organize PDF",
    categoryDescription: null,
    categorySortOrder: 10,
    toolSortOrder: 10,
  };
}

// Behavioural: the error-path transform itself, through the same policy
// boundary discovery and direct routes use. Merge (locked) and Split
// (protected) get no availability exemption: locked/protected governs code
// changes, not admin control, so both fail closed like every other tool.
test("catalog-unavailable transform makes every tool discoverable but unusable", () => {
  const healthy = [
    tool("merge", "active"),
    tool("split", "active"),
    tool("compress", "beta"),
    tool("edit", "coming_soon"),
  ];
  const unavailable = markCatalogUnavailable(healthy);

  assert.equal(unavailable.length, healthy.length);
  for (const entry of unavailable) {
    assert.equal(entry.status, "maintenance", entry.toolSlug);
    assert.equal(entry.maintenanceMessage, CATALOG_UNAVAILABLE_MESSAGE);
    const state = resolveEffectivePublicToolState(entry);
    assert.equal(state.usable, false, `${entry.toolSlug} must not be usable`);
    assert.equal(state.discoverable, true, `${entry.toolSlug} stays listed honestly`);
  }
  // Input is not mutated: the healthy catalog object stays intact.
  assert.equal(healthy[0].status, "active");
  assert.equal(healthy[0].maintenanceMessage, null);
});

// Source-shape guards (labelled as such): the cache contract cannot be
// exercised without Next/vinext + Supabase, so pin the structure that makes
// error results uncacheable -- failures throw inside unstable_cache and are
// handled outside it, while the success path keeps 24h + tag invalidation.
test("catalog data layer throws inside the cache and fails closed outside it", () => {
  const data = readFileSync("lib/public-catalog/data.ts", "utf8");
  assert.doesNotMatch(data, /getFallbackPublicCatalog|getFallbackHomepageTools/);
  assert.match(data, /throw new Error\("public catalog unavailable/);
  assert.match(data, /getUnavailablePublicCatalog\(\)/);
  assert.match(data, /getUnavailableHomepageTools\(\)/);
  // #743 success-path cache contract is preserved exactly.
  assert.match(data, /revalidate: 86400,\n {2}tags: \["public-pdf-catalog"\]/);
  assert.match(data, /revalidate: 86400,\n {2}tags: \["public-homepage-tools"\]/);
  // The exported getters are request-scoped wrappers, not the cached fns.
  assert.match(data, /export const getPublicPdfCatalog = cache\(/);
  assert.match(data, /export const getPublicHomepageTools = cache\(/);
});

// Regression (2026-12-20 CI): catalog-less CI servers (conversion corpus,
// HEIC gate, Edit runtime comparison) had every tool page fail-closed
// blocked. The fixture catalog that unblocks CI must be impossible to
// enable in production: explicit flag AND (non-production NODE_ENV OR CI
// runner); the production Worker is neither.
test("CI fixture catalog cannot bypass production fail-closed", () => {
  const data = readFileSync("lib/public-catalog/data.ts", "utf8");
  assert.match(
    data,
    /process\.env\.LUMEO_CATALOG_FIXTURE === "1" &&\s*\(process\.env\.NODE_ENV !== "production" \|\|\s*process\.env\.CI === "true" \|\|\s*process\.env\.CI === "1"\)/,
  );
  const fallback = readFileSync("lib/public-catalog/fallback.ts", "utf8");
  assert.match(fallback, /source: "fixture"/);
  // The unavailable path still transforms every tool; fixture is separate.
  assert.match(fallback, /markCatalogUnavailable\(getRegistryPublicTools\(\)\)/);
});

test("SEO override errors throw inside the cache; only success null is cached", () => {
  const seo = readFileSync("lib/public-site/seo.ts", "utf8");
  assert.doesNotMatch(seo, /if \(error\) return null/);
  assert.match(seo, /if \(error\) throw new Error\(`public seo override unavailable/);
  assert.match(seo, /revalidate: 86400, tags: \["public-seo-setting"\]/);
});
