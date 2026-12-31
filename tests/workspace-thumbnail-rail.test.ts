import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  computeThumbnailWindow,
  workspaceRailPages,
} from "../lib/pdf/workspace/thumbnails.ts";
import { computeThumbnailWindow as editComputeThumbnailWindow } from "../lib/pdf/edit/thumbnailVirtualization.ts";
import {
  isWorkspaceFitPageRoute,
  isWorkspacePanelRoute,
  isWorkspaceRailRoute,
  isWorkspaceZoomRoute,
  nextWorkspaceZoom,
  organizeGridMinCardPx,
  signStageWidthPercent,
} from "../lib/pdf/workspace/presentation.ts";
import type { WorkspacePage } from "../lib/pdf/workspace/model.ts";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function page(
  id: string,
  rotation: WorkspacePage["rotation"] = 0,
  deleted = false,
): WorkspacePage {
  return {
    id,
    provenance: { sourceDocumentId: "source-secret", sourcePageNumber: 9 },
    rotation,
    deleted,
  };
}

test("rail model is visible pages only, stable ids, rotation kept, provenance dropped", () => {
  const rail = workspaceRailPages([
    page("doc:page:1"),
    page("doc:page:2", 90, true),
    page("doc:page:3", 270),
  ]);
  assert.deepEqual(rail, [
    { id: "doc:page:1", index: 0, rotation: 0 },
    { id: "doc:page:3", index: 1, rotation: 270 },
  ]);
  assert.equal(JSON.stringify(rail).includes("source-secret"), false);
});

test("workspace thumbnails re-export the Edit virtualization core, never a fork", () => {
  assert.equal(computeThumbnailWindow, editComputeThumbnailWindow);
  const window = computeThumbnailWindow({
    pageCount: 300,
    scrollTop: 148 * 120,
    viewportHeight: 148 * 6,
    overscanRows: 4,
  });
  assert.equal(window.virtualized, true);
  assert.equal(window.indices.length, 14);
});

test("rail/panel/zoom route boundary never includes Merge, Split, standalone or Finish", () => {
  for (const route of [
    "/pdf/organize",
    "/pdf/sign",
    "/pdf/add",
    "/pdf/watermark",
    "/pdf/page-numbers",
    "/pdf/header-footer",
    "/pdf/compress",
  ]) {
    assert.equal(isWorkspaceRailRoute(route), true, route);
    assert.equal(isWorkspacePanelRoute(route), true, route);
  }
  // Edit keeps its own page sidebar as the rail; panel still shows.
  assert.equal(isWorkspaceRailRoute("/pdf/edit"), false);
  assert.equal(isWorkspacePanelRoute("/pdf/edit"), true);
  for (const route of [
    "/pdf",
    "/pdf/merge",
    "/pdf/split",
    "/pdf/finish",
    "/pdf/crop",
    "/pdf/extract-text",
    "/pdf/pdf-to-jpg",
    "/pdf/pdf-to-word",
    null,
  ]) {
    assert.equal(isWorkspaceRailRoute(route), false, String(route));
    assert.equal(isWorkspacePanelRoute(route), false, String(route));
    assert.equal(isWorkspaceZoomRoute(route), false, String(route));
  }
  // Zoom controls only where a canvas consumes zoom in this batch.
  assert.deepEqual(
    ["/pdf/edit", "/pdf/organize", "/pdf/sign"].map(isWorkspaceZoomRoute),
    [true, true, true],
  );
  for (const route of ["/pdf/add", "/pdf/compress", "/pdf/watermark"]) {
    assert.equal(isWorkspaceZoomRoute(route), false, route);
  }
  assert.equal(isWorkspaceFitPageRoute("/pdf/sign"), true);
  assert.equal(isWorkspaceFitPageRoute("/pdf/edit"), false);
  assert.equal(isWorkspaceFitPageRoute("/pdf/organize"), false);
});

test("zoom steps snap continuous zoom and stop at both ends", () => {
  assert.equal(nextWorkspaceZoom(1, "in"), 1.25);
  assert.equal(nextWorkspaceZoom(1, "out"), 0.75);
  assert.equal(nextWorkspaceZoom(1.1, "in"), 1.25);
  assert.equal(nextWorkspaceZoom(1.1, "out"), 1);
  assert.equal(nextWorkspaceZoom(4, "in"), null);
  assert.equal(nextWorkspaceZoom(0.5, "out"), null);
  assert.equal(nextWorkspaceZoom(Number.NaN, "in"), 1.25);
});

test("organize min card width and sign stage width genuinely follow zoom/fit", () => {
  // Container-adaptive density (verifier defect): a minimum card
  // width for auto-fill, never viewport column counts that squeezed
  // cards to ~52px between rail and panel at 1280px. The 118px
  // floor keeps label + icons inside the card at max zoom-out.
  assert.equal(organizeGridMinCardPx({ zoom: 1, fitMode: "fit-width" }), 132);
  assert.equal(organizeGridMinCardPx({ zoom: 0.5, fitMode: "custom" }), 118);
  assert.equal(organizeGridMinCardPx({ zoom: 1, fitMode: "custom" }), 132);
  assert.equal(organizeGridMinCardPx({ zoom: 1.25, fitMode: "custom" }), 165);
  assert.equal(organizeGridMinCardPx({ zoom: 2, fitMode: "custom" }), 264);
  assert.equal(organizeGridMinCardPx({ zoom: 4, fitMode: "custom" }), 320);

  assert.equal(
    signStageWidthPercent({ zoom: 2, fitMode: "fit-width", pageAspectRatio: 0.75 }),
    100,
  );
  assert.equal(
    signStageWidthPercent({ zoom: 2, fitMode: "custom", pageAspectRatio: 0.75 }),
    200,
  );
  assert.equal(
    signStageWidthPercent({ zoom: 0.5, fitMode: "custom", pageAspectRatio: 0.75 }),
    50,
  );
  // Fit page: 512px frame height, A4-ish aspect, 800px frame width.
  const fitPage = signStageWidthPercent({
    zoom: 1,
    fitMode: "fit-page",
    pageAspectRatio: 0.75,
    frameHeightPx: 512,
    frameWidthPx: 800,
  });
  assert.equal(Math.round(fitPage), 48);
});

test("rail is client-only, keyboard accessible and never mutates the document", () => {
  const rail = read("components/pdf/workspace/WorkspaceThumbnailRail.tsx");
  assert.match(rail, /^"use client";/);
  assert.match(rail, /workspaceRailPages/);
  assert.match(rail, /key=\{page\.id\}/);
  assert.match(rail, /aria-current=\{current \? "page" : undefined\}/);
  assert.match(rail, /ArrowDown/);
  assert.match(rail, /updateViewContext\(\{\s*currentPageId: pageId/);
  assert.match(rail, /usePageThumbnails/);
  assert.match(rail, /copyArrayBuffer\(revisionBytes\)/);
  assert.doesNotMatch(
    rail,
    /localStorage|sessionStorage|indexedDB|fetch\(|publishRevision|continueCurrent|<h1[\s>]/i,
  );
  assert.doesNotMatch(rail, /provenance/);

  const hook = read("components/pdf/workspace/usePageThumbnails.ts");
  assert.match(hook, /revokeObjectURL/);
  assert.match(hook, /canvas\.width = 0/);
  assert.match(hook, /task\.cancel\(\)/);
  assert.match(hook, /THUMBNAIL_CONCURRENCY = 3/);

  const sidebar = read("components/pdf/edit/PageThumbnailSidebar.tsx");
  assert.match(sidebar, /usePageThumbnails/);
  assert.doesNotMatch(sidebar, /renderPageWithTimeout|computeThumbnailWindow/);
});

test("shell mounts rail/panel lazily, desktop only, children untouched otherwise", () => {
  const shell = read("components/pdf/workspace/WorkspaceShell.tsx");
  assert.match(shell, /^"use client";/);
  assert.match(shell, /dynamic\(/);
  assert.match(shell, /ssr: false/);
  assert.match(shell, /min-width: 1024px/);
  assert.match(shell, /isWorkspaceRailRoute\(pathname\)/);
  assert.match(shell, /isWorkspacePanelRoute\(pathname\)/);
  // Constant DOM shape: inactive shell is display:contents, never a
  // fragment swap that would remount tool children and lose state.
  assert.match(shell, /"contents"/);
  assert.doesNotMatch(shell, /return <>\{children\}<\/>/);
  assert.doesNotMatch(
    shell,
    /localStorage|sessionStorage|indexedDB|fetch\(|<h1[\s>]/i,
  );
  const layout = read("app/pdf/layout.tsx");
  assert.match(layout, /<WorkspaceShell>\{children\}<\/WorkspaceShell>/);
  assert.doesNotMatch(layout, /"use client"/);
});
