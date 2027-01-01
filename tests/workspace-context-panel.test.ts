import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { visibleDocumentHealthSuggestions } from "../lib/pdf/workspace/documentHealth.ts";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("visible health suggestions are one per area, at most two, single-sourced", () => {
  const suggestions = visibleDocumentHealthSuggestions({
    byteLength: 40 * 1024 * 1024,
    pageCount: 10,
    hasSearchableText: false,
    scannedPageCount: 3,
    rotatedPageCount: 2,
    imageHeavy: true,
  });
  assert.equal(suggestions.length, 2);
  assert.equal(
    new Set(suggestions.map((suggestion) => suggestion.area)).size,
    suggestions.length,
  );
  assert.deepEqual(
    visibleDocumentHealthSuggestions({
      byteLength: 1024,
      pageCount: 1,
      hasSearchableText: true,
      scannedPageCount: 0,
      rotatedPageCount: 0,
      imageHeavy: false,
    }),
    [],
  );
  // Strip and panel consume the same selector, never divergent copies.
  for (const file of [
    "components/pdf/workspace/WorkspaceDocumentHealth.tsx",
    "components/pdf/workspace/WorkspaceContextPanel.tsx",
  ]) {
    assert.match(read(file), /visibleDocumentHealthSuggestions/, file);
  }
});

test("panel is presentational, client-only and storage/network free", () => {
  const panel = read("components/pdf/workspace/WorkspaceContextPanel.tsx");
  assert.match(panel, /^"use client";/);
  assert.match(panel, /data-workspace-context-panel/);
  assert.match(panel, /visibleWorkspaceHistory/);
  assert.match(panel, /Review &amp; finish/);
  assert.doesNotMatch(
    panel,
    /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|publishRevision|syncRevision|<h1[\s>]/i,
  );
});

test("desktop health strip folds into the panel only where the panel mounts", () => {
  const health = read("components/pdf/workspace/WorkspaceDocumentHealth.tsx");
  // Route-aware (verifier defect): Finish has no contextual panel,
  // so an unconditional lg:hidden made suggestions vanish there.
  assert.match(health, /isWorkspacePanelRoute\(pathname\) \? "lg:hidden"/);
  assert.match(health, /usePathname/);
  assert.match(health, /aria-label="Document suggestions"/);
});

test("zoom consumers are wired and non-consumers keep the read-only chip", () => {
  const status = read("components/pdf/workspace/WorkspaceStatusBar.tsx");
  assert.match(status, /isWorkspaceZoomRoute\(pathname\)/);
  assert.match(status, /aria-label="Zoom in"/);
  assert.match(status, /aria-label="Zoom out"/);
  assert.match(status, /data-workspace-view-chip/);
  // No duplicated "Fit width" chip + button: the zoom-route chip
  // shows the zoom percentage only; the pressed fit button names
  // the mode.
  assert.doesNotMatch(
    status,
    /fitMode === "custom"\s*\? workspaceZoomLabel/,
  );

  const sign = read("components/pdf/SignPdfTool.tsx");
  assert.match(sign, /signStageWidthPercent/);
  assert.match(sign, /data-sign-stage-frame/);
  assert.doesNotMatch(sign, /Deliberately not built or since removed: zoom/);

  const organize = read("components/pdf/OrganizePdfTool.tsx");
  assert.match(organize, /organizeGridMinCardPx/);
  assert.match(organize, /repeat\(auto-fill, minmax\(min\(100%,/);
  assert.doesNotMatch(organize, /xl:grid-cols-5/);
  assert.match(organize, /data-organize-current/);
  assert.match(organize, /item\.id === viewContext\.currentPageId/);

  const edit = read("components/pdf/EditPdfTool.tsx");
  assert.match(edit, /useWorkspaceViewContext/);
  assert.match(edit, /viewContext\.fitMode === "custom"/);
  assert.doesNotMatch(edit, /const \[zoom, setZoom\] = useState\(1\)/);
  // Arrival page sync (verifier defect): Edit derives its page from
  // the shared view context, so canvas and status bar agree.
  assert.match(edit, /editPageIds\.indexOf\(viewContext\.currentPageId\)/);
  assert.match(edit, /contextPageIndex >= 0 \? contextPageIndex : localPageIndex/);
  assert.doesNotMatch(edit, /const \[pageIndex, setPageIndex\] = useState\(0\)/);
});
