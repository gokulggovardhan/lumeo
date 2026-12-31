import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import {
  BRAND_GROUPS,
  DISCOVERY_CATEGORIES,
  FOOTER_TOOL_LINKS,
  PUBLIC_CATALOG_CATEGORIES,
  ROUTE_TOOLS,
  TOOL_REGISTRY,
  getToolByRoute,
} from "../lib/tools/registry.ts";
import { TOOL_SEO_CONTENT } from "../lib/tools/registry-content.ts";
import { PUBLIC_ROUTE_PATHS } from "../lib/public-site/routes.ts";

// Signature Registry Phase 1a invariants + no-copy-resurrection guards.
test("registry holds 48 actions, 17 route owners, 9 brand groups, 8 categories", () => {
  assert.equal(TOOL_REGISTRY.length, 48);
  assert.equal(ROUTE_TOOLS.length, 17);
  assert.equal(BRAND_GROUPS.length, 9);
  assert.equal(DISCOVERY_CATEGORIES.length, 8);
  assert.equal(PUBLIC_CATALOG_CATEGORIES.length, 6);
});

test("slugs and owner routes are unique; every live route resolves to an owner", () => {
  assert.equal(new Set(TOOL_REGISTRY.map((e) => e.slug)).size, TOOL_REGISTRY.length);
  assert.equal(new Set(ROUTE_TOOLS.map((e) => e.route)).size, ROUTE_TOOLS.length);
  for (const entry of TOOL_REGISTRY) {
    if (entry.live && entry.route) {
      assert.ok(getToolByRoute(entry.route), `${entry.slug} route ${entry.route} has no owner`);
    }
    if (entry.live) assert.ok(entry.route, `${entry.slug} live without route`);
  }
});

test("every tool processes on-browser only; categories and brand groups are closed", () => {
  const categories = new Set(DISCOVERY_CATEGORIES.map((c) => c.id));
  const brands = new Set(BRAND_GROUPS.map((g) => g.key));
  const publicCategories = new Set(PUBLIC_CATALOG_CATEGORIES.map((c) => c.slug));
  for (const entry of TOOL_REGISTRY) {
    assert.equal(entry.processing, "browser", entry.slug);
    assert.ok(categories.has(entry.category), entry.slug);
    assert.ok(brands.has(entry.brandGroup), entry.slug);
    if (entry.routeOwner) {
      assert.ok(entry.publicCategorySlug && publicCategories.has(entry.publicCategorySlug), entry.slug);
      assert.ok(entry.plainName && entry.tileDescription && entry.catalogTitle, entry.slug);
    }
  }
});

test("index intent matches sitemap membership for every route owner", () => {
  for (const entry of ROUTE_TOOLS) {
    assert.equal(entry.index, true, entry.slug);
    assert.ok(entry.route && PUBLIC_ROUTE_PATHS.includes(entry.route), entry.slug);
    assert.ok(entry.sitemap, entry.slug);
  }
});

test("plain names and catalog titles are unique across route owners", () => {
  assert.equal(new Set(ROUTE_TOOLS.map((e) => e.plainName)).size, ROUTE_TOOLS.length);
  assert.equal(new Set(ROUTE_TOOLS.map((e) => e.catalogTitle)).size, ROUTE_TOOLS.length);
});

test("SEO related tools resolve to registry routes and never self-link", () => {
  for (const [route, entry] of Object.entries(TOOL_SEO_CONTENT)) {
    assert.ok(getToolByRoute(route), `SEO route ${route} not in registry`);
    for (const related of entry.relatedTools ?? []) {
      assert.notEqual(related.href, route, `${route} self-link`);
      assert.ok(getToolByRoute(related.href), `${route} related ${related.href} unresolved`);
    }
  }
  assert.equal(Object.keys(TOOL_SEO_CONTENT).length, 17);
});

test("footer links resolve to registry routes", () => {
  assert.equal(FOOTER_TOOL_LINKS.length, 7);
  for (const link of FOOTER_TOOL_LINKS) assert.ok(getToolByRoute(link.href), link.href);
});

test("Merge and Split entries exist and their pages remain present untouched by design", () => {
  assert.ok(getToolByRoute("/pdf/merge"));
  assert.ok(getToolByRoute("/pdf/split"));
  assert.ok(existsSync("app/pdf/merge/page.tsx"));
  assert.ok(existsSync("app/pdf/split/page.tsx"));
});

test("no pre-registry copy resurrects outside the registry files", () => {
  const banned: [string, string[]][] = [
    ["lib/tools/tiles.ts", ["TILE_DESCRIPTION", "TILE_LABEL", "POPULAR_TOOL_SLUGS", "CATEGORY_BY_TOOL"]],
    ["lib/public-catalog/fallback.ts", ["supplementalFallbackTools", "categoryMap", "toolCategory"]],
    ["components/pdf/ToolSeoContent.tsx", ["const TOOL_SEO"]],
    ["components/pdf/toolFaqs.ts", ["question:"]],
    ["components/pdf/PdfToolRegistry.tsx", ["bullets: ["]],
    ["components/PublicFooter.tsx", ['href: "/pdf/merge"', 'href: "/pdf/split"']],
    ["lib/tools/catalog.ts", ["searchAliases: ["]],
  ];
  for (const [path, needles] of banned) {
    const source = readFileSync(path, "utf8");
    for (const needle of needles) {
      assert.ok(!source.includes(needle), `${path} resurrects copy: ${needle}`);
    }
  }
});

test("registry-content stays out of discovery/search client paths", () => {
  for (const path of [
    "lib/tools/registry.ts",
    "lib/tools/catalog.ts",
    "lib/tools/tiles.ts",
    "lib/tools/discovery-search.ts",
  ]) {
    assert.ok(
      !readFileSync(path, "utf8").includes("registry-content"),
      `${path} must not import registry-content`,
    );
  }
});
