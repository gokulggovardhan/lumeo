import assert from "node:assert/strict";
import test from "node:test";
import { lumeoTools } from "../lib/tools/catalog.ts";
import { pdfToolDefinitions } from "../lib/tools/registry.ts";

function findAction(slug: string) {
  for (const tool of lumeoTools) {
    const action = tool.actions.find((item) => item.slug === slug);
    if (action) return action;
  }
  return undefined;
}

test("organizer actions are live and routed to /pdf/organize", () => {
  for (const slug of ["reorder", "rotate", "remove-pages", "duplicate-page"]) {
    const action = findAction(slug);
    assert.ok(action, `expected action ${slug} to exist`);
    assert.equal(action?.live, true);
    assert.equal(action?.route, "/pdf/organize");
  }
});

test("extract-pages stays routed to the existing Split tool", () => {
  const action = findAction("extract-pages");
  assert.equal(action?.route, "/pdf/split");
});

test("extract-text is live and routed to /pdf/extract-text", () => {
  const action = findAction("extract-text");
  assert.equal(action?.live, true);
  assert.equal(action?.route, "/pdf/extract-text");
});

test("html-to-pdf is live and routed to /pdf/html-to-pdf", () => {
  const action = findAction("html-to-pdf");
  assert.equal(action?.live, true);
  assert.equal(action?.route, "/pdf/html-to-pdf");
});

test("registry PdfTool definitions include the three new tools", () => {
  const slugs = pdfToolDefinitions().map((tool) => tool.slug);
  assert.ok(slugs.includes("organize"));
  assert.ok(slugs.includes("html-to-pdf"));
  assert.ok(slugs.includes("extract-text"));
});

test("edit is live and routed to /pdf/edit", () => {
  const action = findAction("edit");
  assert.ok(action, "expected action edit to exist");
  assert.equal(action?.live, true);
  assert.equal(action?.route, "/pdf/edit");
});

test("registry PdfTool definitions include edit", () => {
  assert.ok(pdfToolDefinitions().some((tool) => tool.slug === "edit"));
});

test("watermark is live and routed to /pdf/watermark", () => {
  const action = findAction("watermark");
  assert.ok(action, "expected action watermark to exist");
  assert.equal(action?.live, true);
  assert.equal(action?.route, "/pdf/watermark");
});

test("registry PdfTool definitions include watermark", () => {
  assert.ok(pdfToolDefinitions().some((tool) => tool.slug === "watermark"));
});
