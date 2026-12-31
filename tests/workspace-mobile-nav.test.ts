import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("mobile Workspace keeps the locked four-destination navigation model", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");

  assert.match(nav, /area: "edit", label: "Edit"/);
  assert.match(nav, /area: "pages", label: "Pages"/);
  assert.match(nav, />\s*More\s*</);
  assert.match(nav, />\s*Finish\s*</);

  assert.match(nav, /area: "sign", label: "Sign"/);
  assert.match(nav, /area: "enhance", label: "Add"/);
  assert.match(nav, /area: "optimize", label: "Compress"/);

  const directItems =
    nav.match(/const directItems:[\s\S]*?const moreItems:/)?.[0] ?? "";
  assert.doesNotMatch(directItems, /area: "sign"/);
  assert.doesNotMatch(directItems, /area: "enhance"/);
  assert.doesNotMatch(directItems, /area: "optimize"/);
});

test("mobile Workspace reserves safe-area space and keeps practical touch targets", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");
  const workspace = read("components/pdf/workspace/ToolWorkspace.tsx");
  const layout = read("app/pdf/layout.tsx");

  assert.match(nav, /max-width: 1023px/);
  assert.match(nav, /lg:hidden/);
  assert.match(nav, /safe-area-inset-bottom/);
  assert.match(nav, /min-h-12/);
  assert.match(nav, /--workspace-mobile-nav-offset/);
  assert.match(workspace, /var\(--workspace-mobile-nav-offset, 0px\)/);
  assert.match(layout, /WorkspaceMobileNav/);
});

test("mobile Workspace navigation preserves connected-document routing and accessible More behavior", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");

  assert.match(nav, /continueCurrent\(area\)/);
  assert.match(nav, /aria-label="PDF Workspace mobile navigation"/);
  assert.match(nav, /aria-expanded=\{moreOpen\}/);
  assert.match(nav, /aria-controls="workspace-mobile-more"/);
  // Batch B: Esc handling and focus return live in WorkspaceSheet;
  // the nav passes its More button as the focus-return target.
  const sheet = read("components/pdf/workspace/WorkspaceSheet.tsx");
  assert.match(sheet, /event\.key === "Escape"/);
  assert.match(nav, /returnFocusRef=\{moreButtonRef\}/);
  assert.match(sheet, /previouslyFocused\.focus\(\)/);
});

test("Batch B More is one modal bottom sheet, not a second popover pattern", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");
  const sheet = read("components/pdf/workspace/WorkspaceSheet.tsx");

  // Single sheet host: More tools + contextual panel are sections of
  // the one WorkspaceSheet; no absolute popover menu remains.
  assert.match(nav, /<WorkspaceSheet/);
  assert.equal(nav.match(/<WorkspaceSheet/g)?.length, 1);
  assert.doesNotMatch(nav, /aura-menu-reveal|absolute bottom-\[calc\(100%/);
  assert.match(nav, /aria-haspopup="dialog"/);
  assert.match(nav, /title="More tools"/);
  assert.match(nav, /returnFocusRef=\{moreButtonRef\}/);

  // Contextual panel joins as a lazy client-only sheet section on
  // panel routes only (never Finish/Merge/Split/standalone), so it
  // adds no SSR weight and never enters protected route bundles.
  assert.match(nav, /dynamic\(/);
  assert.match(nav, /import\("\.\/WorkspaceContextPanel"\)/);
  assert.match(nav, /WorkspaceContextPanelSheetSection/);
  assert.match(nav, /ssr: false/);
  assert.match(nav, /isWorkspacePanelRoute\(pathname\)/);

  // Sheet dialog contract: modal, labelled, safe-area, scroll lock,
  // Esc/backdrop close, focus trap and focus return, mobile only.
  assert.match(sheet, /^"use client";/);
  assert.match(sheet, /role="dialog"/);
  assert.match(sheet, /aria-modal="true"/);
  assert.match(sheet, /aria-labelledby=\{titleId\}/);
  assert.match(sheet, /data-workspace-sheet/);
  assert.match(sheet, /safe-area-inset-bottom/);
  assert.match(sheet, /lg:hidden/);
  assert.match(sheet, /event\.key === "Escape"/);
  assert.match(sheet, /data-workspace-sheet-dismiss/);
  assert.match(sheet, /onClick=\{onClose\}/);
  assert.match(sheet, /event\.key !== "Tab"/);
  assert.match(sheet, /previouslyFocused\.focus\(\)/);
  assert.match(sheet, /document\.body\.style\.overflow = "hidden"/);
  assert.match(sheet, /document\.body\.style\.overflow = previousOverflow/);
  assert.match(sheet, /overscroll-contain/);
  assert.match(sheet, /motion-reduce:transition-none/);

  // No document data storage, network or analytics in either file.
  for (const source of [nav, sheet]) {
    assert.doesNotMatch(
      source,
      /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|analytics|track\(/i,
    );
  }
});

test("Batch B sheet closes on desktop crossing and panel content is shared", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");
  const panel = read("components/pdf/workspace/WorkspaceContextPanel.tsx");

  // A hidden lg sheet must not keep scroll lock / focus trap alive.
  assert.match(nav, /min-width: 1024px/);
  assert.match(nav, /const moreOpen = openPath === pathname && !desktop;/);
  assert.match(nav, /if \(media\.matches\) setOpenPath\(null\);/);

  // Desktop panel and mobile sheet section render the same content
  // component; sheet navigation closes the sheet before routing and
  // only after continueCurrent succeeds.
  assert.match(panel, /export function WorkspaceContextPanelContent/);
  assert.match(panel, /export function WorkspaceContextPanelSheetSection/);
  assert.equal(panel.match(/<WorkspaceContextPanelContent/g)?.length, 2);
  assert.match(panel, /data-workspace-context-panel-sheet/);
  assert.match(
    panel,
    /if \(!continueCurrent\(target\)\) return;\s+onNavigate\?\.\(\);\s+router\.push/,
  );
  // Desktop collapse controls and geometry hooks are preserved.
  assert.match(panel, /aria-label="Hide document panel"/);
  assert.match(panel, /aria-label="Show document panel"/);
  assert.match(panel, /data-collapsed="true"/);
});

test("mobile navigation is guard-checked and closes More before the dialog", () => {
  const nav = read("components/pdf/workspace/WorkspaceMobileNav.tsx");
  assert.match(nav, /requestWorkspaceAction/);
  assert.match(nav, /\{ kind: "navigate", fromArea: activeArea, toArea: area \}/);
  // The More menu closes before the guard is requested, so a confirm
  // dialog never opens underneath it.
  assert.ok(
    nav.indexOf("setOpenPath(null);\n    requestWorkspaceAction") >= 0,
  );
});
