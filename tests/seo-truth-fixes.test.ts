import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Phase 1b low-risk truth fixes (Signature Premium V1.0 prep, stream B).
// Merge/Split are totally excluded: their entries and schema output must
// stay exactly as they were; footer completion and the USD offer currency
// are deliberately deferred because both would change Merge/Split output.

const TOOL_ROUTES = [
  "/heic-to-jpeg",
  "/pdf/merge",
  "/pdf/split",
  "/pdf/compress",
  "/pdf/jpg-to-pdf",
  "/pdf/pdf-to-jpg",
  "/pdf/sign",
  "/pdf/organize",
  "/pdf/extract-text",
  "/pdf/edit",
  "/pdf/watermark",
  "/pdf/crop",
  "/pdf/page-numbers",
  "/pdf/header-footer",
  "/pdf/word-to-pdf",
  "/pdf/pdf-to-word",
  "/pdf/html-to-pdf",
];

function toolSeoEntries() {
  const source = readFileSync("components/pdf/ToolSeoContent.tsx", "utf8");
  const entries = new Map<string, string>();
  const parts = source.split(/^ {2}"([^"]+)": \{$/m);
  for (let i = 1; i < parts.length; i += 2) {
    entries.set(parts[i], parts[i + 1]);
  }
  return entries;
}

function relatedHrefs(block: string | undefined) {
  if (!block) return null;
  const match = block.match(/relatedTools: \[([\s\S]*?)\n {4}\],/);
  if (!match) return null;
  return [...match[1].matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
}

test("every live tool page offers related-tool links (17/17)", () => {
  const entries = toolSeoEntries();
  assert.deepEqual([...entries.keys()], TOOL_ROUTES);
  for (const route of TOOL_ROUTES) {
    const hrefs = relatedHrefs(entries.get(route));
    assert.ok(hrefs, `${route} must have relatedTools`);
    assert.ok(hrefs.length >= 2 && hrefs.length <= 4, `${route} related count`);
    assert.equal(new Set(hrefs).size, hrefs.length, `${route} duplicate related link`);
    for (const href of hrefs) {
      assert.ok(TOOL_ROUTES.includes(href), `${route} links to unknown tool ${href}`);
      assert.notEqual(href, route, `${route} must not link to itself`);
    }
  }
});

test("Merge and Split related links are unchanged by this batch", () => {
  const entries = toolSeoEntries();
  assert.deepEqual(relatedHrefs(entries.get("/pdf/merge")), [
    "/pdf/split",
    "/pdf/organize",
    "/pdf/compress",
  ]);
  assert.deepEqual(relatedHrefs(entries.get("/pdf/split")), [
    "/pdf/merge",
    "/pdf/organize",
    "/pdf/crop",
  ]);
});

test("dead FAQ/HowTo schema builders stay removed", () => {
  const schema = readFileSync("lib/public-site/schema.ts", "utf8");
  assert.doesNotMatch(schema, /buildFaqSchema|buildHowToSchema/);
  assert.doesNotMatch(schema, /FAQPage|HowTo/);
  // The live builders and the free-price truth remain; the offer currency
  // is untouched here because changing it would alter Merge/Split schema.
  assert.match(schema, /buildBreadcrumbSchema/);
  assert.match(schema, /buildSoftwareApplicationSchema/);
  assert.match(schema, /price: "0"/);
});

test("guides metadata title and description are descriptive lengths", () => {
  const source = readFileSync("app/guides/page.tsx", "utf8");
  const metadata = source.split("function ToolGuide")[0];
  const titleMatch = metadata.match(/absolute: "([^"]+)"/);
  assert.ok(titleMatch, "guides absolute title must exist");
  const title = titleMatch[1];
  assert.ok(title.length >= 30 && title.length <= 60, `guides title length ${title.length}`);
  const descriptions = [...metadata.matchAll(/description:\s*\n?\s*"([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.equal(descriptions.length, 3);
  for (const description of descriptions) {
    assert.ok(
      description.length >= 120 && description.length <= 160,
      `guides description length ${description.length}`,
    );
  }
  // OpenGraph and Twitter titles match the document title.
  assert.equal(metadata.split(`"${title}"`).length - 1, 3);
  assert.match(metadata, /canonical: "\/guides"/);
});
