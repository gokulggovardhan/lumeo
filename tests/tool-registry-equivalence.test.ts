import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lumeoTools, DISCOVERY_CATEGORY_LABEL, PROCESSING_LABEL } from "../lib/tools/catalog.ts";
import {
  buildRegistryDiscoveryTiles,
  buildRegistryTiles,
  FOOTER_TOOL_LINKS,
  pdfToolDefinitions,
  registryPublicTools,
} from "../lib/tools/registry.ts";
import * as registryContent from "../lib/tools/registry-content.ts";
import { PUBLIC_ROUTE_CONFIG } from "../lib/public-site/routes.ts";
import { markCatalogUnavailable } from "../lib/public-catalog/unavailable.ts";

// Signature Registry Phase 1a identical-output proof. The golden fixture
// was generated from main 35c166bc (post #804/#809/#806) BEFORE any
// registry code existed, by importing the then-current catalog, tiles,
// PdfToolRegistry, fallback, routes, footer, ToolSeoContent and toolFaqs
// modules. Every surface rewired onto the registry must reproduce it
// exactly -- including Merge (locked) and Split (protected) entries,
// whose pages/components are untouched in Phase 1a.
const golden = JSON.parse(
  readFileSync("tests/fixtures/tool-registry-golden.json", "utf8"),
);

test("golden baseline is the pre-registry main", () => {
  assert.equal(golden.baseline, "35c166bceb393ee5c7030016058bc4212b8cf6ce");
});

test("catalog derived from registry equals golden", () => {
  assert.deepEqual(PROCESSING_LABEL, golden.processingLabel);
  assert.deepEqual(DISCOVERY_CATEGORY_LABEL, golden.discoveryCategoryLabel);
  assert.deepEqual(lumeoTools, golden.lumeoTools);
});

test("discovery tiles derived from registry equal golden", () => {
  assert.deepEqual(buildRegistryTiles(lumeoTools), golden.tiles);
  assert.deepEqual(buildRegistryDiscoveryTiles(lumeoTools), golden.discoveryTiles);
});

test("PdfToolRegistry definitions derived from registry equal golden", () => {
  assert.deepEqual(pdfToolDefinitions(), golden.pdfTools);
});

test("public-catalog fallback listing derived from registry equals golden", () => {
  const tools = registryPublicTools();
  assert.deepEqual(tools, golden.fixtureCatalog.tools);
  const unavailable = markCatalogUnavailable(tools);
  assert.deepEqual(unavailable, golden.unavailableCatalog.tools);
});

test("public route config derived from registry equals golden", () => {
  assert.deepEqual(PUBLIC_ROUTE_CONFIG, golden.publicRouteConfig);
});

test("footer tool links derived from registry equal golden", () => {
  assert.deepEqual(
    [...FOOTER_TOOL_LINKS, { label: "All PDF Tools", href: "/pdf-tools" }],
    golden.footerGroups[0].links,
  );
});

test("below-tool SEO content equals golden for all 17 routes incl Merge/Split", () => {
  assert.deepEqual(registryContent.TOOL_SEO_CONTENT, golden.toolSeo);
  assert.ok(registryContent.TOOL_SEO_CONTENT["/pdf/merge"]);
  assert.ok(registryContent.TOOL_SEO_CONTENT["/pdf/split"]);
});

test("guides FAQ arrays equal golden in order", () => {
  for (const [name, faqs] of Object.entries(golden.guidesFaqs)) {
    assert.deepEqual(
      (registryContent as Record<string, unknown>)[name],
      faqs,
      name,
    );
  }
});
