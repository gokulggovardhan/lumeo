import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { toolMatchesQuery } from "../lib/tools/discovery-search.ts";
import type { Tile } from "../lib/tools/tiles.ts";

function tile(overrides: Partial<Tile> = {}): Tile {
  return {
    slug: "reorder",
    route: "/pdf/organize",
    label: "Organize PDF",
    description: "Reorder, rotate, duplicate, or remove PDF pages.",
    glyph: "compose",
    accent: "sage",
    category: "organize",
    categoryLabel: "Organize",
    brandedCategory: "Compose",
    processing: "browser",
    availability: "active",
    maintenanceMessage: null,
    aliases: ["reorder", "rotate", "remove-pages", "duplicate-page"],
    capabilities: ["Page Re-Order", "Rotate pages", "Remove pages", "Duplicate page"],
    popular: false,
    ...overrides,
  };
}

test("discovery search matches names, descriptions, categories, aliases, and bundled capabilities", () => {
  const organize = tile();
  assert.equal(toolMatchesQuery(organize, "ORGANIZE"), true);
  assert.equal(toolMatchesQuery(organize, "rotate"), true);
  assert.equal(toolMatchesQuery(organize, "remove pages"), true);
  assert.equal(toolMatchesQuery(organize, "compose"), true);
  assert.equal(toolMatchesQuery(organize, "unrelated"), false);
});

test("discovery search exposes plain-language action vocabulary", () => {
  assert.equal(toolMatchesQuery(tile({ label: "Merge PDF", aliases: ["join pdfs", "combine pdfs"] }), "join"), true);
  assert.equal(toolMatchesQuery(tile({ label: "Compress PDF", aliases: ["reduce size", "make smaller"] }), "reduce size"), true);
  assert.equal(toolMatchesQuery(tile({ label: "Sign PDF", aliases: ["signature", "esign"] }), "signature"), true);
  assert.equal(toolMatchesQuery(tile({ label: "Edit PDF", aliases: ["write", "change text"] }), "write"), true);
  assert.equal(toolMatchesQuery(tile({ label: "JPG to PDF", aliases: ["image", "photo to pdf"] }), "photo"), true);
  assert.equal(toolMatchesQuery(tile({ label: "Extract Text", aliases: ["copy text", "read text"] }), "read text"), true);
});

test("public category mapping keeps specialist tools in clear homes", async () => {
  const { BRAND_GROUPS, DISCOVERY_CATEGORY_LABEL, getToolBySlug } = await import(
    "../lib/tools/registry.ts"
  );
  assert.equal(DISCOVERY_CATEGORY_LABEL.organize, "Pages");
  assert.equal(DISCOVERY_CATEGORY_LABEL.edit, "Edit");
  assert.equal(DISCOVERY_CATEGORY_LABEL["sign-fill"], "Sign");
  assert.equal(DISCOVERY_CATEGORY_LABEL.optimize, "Compress");
  assert.equal(DISCOVERY_CATEGORY_LABEL.recognize, "OCR & Text");
  assert.equal(DISCOVERY_CATEGORY_LABEL["image-tools"], "Images");
  assert.equal(BRAND_GROUPS.find((g) => g.key === "seal")?.category, "sign-fill");
  assert.equal(getToolBySlug("extract-text")?.category, "recognize");
  assert.equal(getToolBySlug("heic-to-jpeg")?.category, "image-tools");
});

test("directory uses direct links, combined filters, live counts, and truthful availability", () => {
  const source = readFileSync("components/tools/ToolsExplorer.tsx", "utf8");
  for (const label of [
    "All",
    "Pages",
    "Edit",
    "Convert",
    "Sign",
    "Compress",
    "OCR & Text",
    "Images",
  ]) {
    assert.match(source, new RegExp(label));
  }
  assert.match(source, /aria-pressed=\{category === filter\.id\}/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /href=\{tool\.route\}/);
  assert.match(source, /Temporarily unavailable/);
  assert.doesNotMatch(source, /Notify me/);
  assert.match(source, /On device/);
  assert.match(source, /Local-first by default/);
  assert.doesNotMatch(source, /Popular PDF tools/);
});

test("slash and Escape keyboard contracts are explicit", () => {
  const source = readFileSync("components/tools/ToolsExplorer.tsx", "utf8");
  assert.match(source, /event\.key === "\/"/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /inputRef\.current\?\.focus\(\)/);
  assert.match(source, /setQuery\(""\)/);
});

test("command palette reuses catalog aliases and traps focus", () => {
  const index = readFileSync("lib/command-palette/index.ts", "utf8");
  const dialog = readFileSync("components/CommandPaletteDialog.tsx", "utf8");
  assert.match(index, /\.\.\.tile\.aliases/);
  assert.match(index, /\.\.\.tile\.capabilities/);
  assert.doesNotMatch(index, /const TOOL_ALIASES/);
  assert.match(dialog, /event\.key !== "Tab"/);
  assert.match(dialog, /onKeyDown=\{handleDialogKeyDown\}/);
  assert.match(dialog, /aria-modal="true"/);
});

test("directory keeps heavy PDF engines out of its component graph", () => {
  const sources = [
    readFileSync("app/pdf-tools/page.tsx", "utf8"),
    readFileSync("components/tools/ToolsExplorer.tsx", "utf8"),
    readFileSync("lib/tools/tiles.ts", "utf8"),
  ].join("\n");
  assert.doesNotMatch(sources, /pdfjs-dist|pdf-lib|heic-decode|JSZip/);
});

test("resolved discovery availability comes from the shared public catalog status", () => {
  const resolver = readFileSync("lib/tools/resolve.ts", "utf8");
  const registry = readFileSync("lib/tools/registry.ts", "utf8");
  assert.match(resolver, /resolveEffectivePublicToolState\(dbTool\)/);
  assert.match(resolver, /dbStatus: state\.status/);
  assert.match(registry, /action\.dbStatus === "maintenance"/);
  assert.match(registry, /action\.dbStatus === "coming_soon"/);
  assert.match(registry, /action\.dbStatus === "hidden"/);
});
