import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isWorkspaceHeaderRoute,
  isWorkspaceStatusRoute,
  workspaceAreaForRoute,
  workspaceHeaderDownloadState,
  WORKSPACE_HEADER_NAV,
  WORKSPACE_HEADER_ROUTES,
  WORKSPACE_STATUS_ROUTES,
} from "../lib/pdf/workspace/presentation.ts";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("header/status route boundary never includes Merge, Split or creator tools", () => {
  for (const route of [
    "/pdf/edit",
    "/pdf/organize",
    "/pdf/sign",
    "/pdf/add",
    "/pdf/watermark",
    "/pdf/page-numbers",
    "/pdf/header-footer",
    "/pdf/compress",
    "/pdf/finish",
  ]) {
    assert.equal(isWorkspaceHeaderRoute(route), true, route);
  }
  for (const route of [
    "/pdf",
    "/pdf/merge",
    "/pdf/split",
    "/pdf/crop",
    "/pdf/extract-text",
    "/pdf/pdf-to-jpg",
    "/pdf/pdf-to-word",
    "/pdf/jpg-to-pdf",
    "/pdf/word-to-pdf",
    "/pdf/html-to-pdf",
    "/pdf-tools",
    null,
  ]) {
    assert.equal(isWorkspaceHeaderRoute(route), false, String(route));
    assert.equal(isWorkspaceStatusRoute(route), false, String(route));
  }
  // Status bar hidden on Finish; header still shows there.
  assert.equal(isWorkspaceStatusRoute("/pdf/finish"), false);
  assert.deepEqual(
    [...WORKSPACE_STATUS_ROUTES],
    WORKSPACE_HEADER_ROUTES.filter((route) => route !== "/pdf/finish"),
  );
});

test("header nav is Edit/Pages/Sign/Add/Finish and Compress stays reachable elsewhere", () => {
  assert.deepEqual(
    WORKSPACE_HEADER_NAV.map((item) => item.label),
    ["Edit", "Pages", "Sign", "Add", "Finish"],
  );
  assert.deepEqual(
    WORKSPACE_HEADER_NAV.map((item) => item.area),
    ["edit", "pages", "sign", "enhance", "export"],
  );
  // Compress remains in continuation targets, mobile More and Finish.
  assert.match(read("lib/pdf/workspace/continuation.ts"), /label: "Compress"/);
  assert.match(
    read("components/pdf/workspace/WorkspaceMobileNav.tsx"),
    /label: "Compress"/,
  );
  assert.match(
    read("components/pdf/workspace/WorkspaceFinish.tsx"),
    /Reduce size first/,
  );
  assert.equal(workspaceAreaForRoute("/pdf/compress"), "optimize");
  assert.equal(workspaceAreaForRoute("/pdf/watermark"), "enhance");
  assert.equal(workspaceAreaForRoute("/pdf/merge"), null);
  assert.equal(workspaceAreaForRoute("/pdf/split"), null);
});

test("header Download is hidden on Finish and disabled while a draft is unsaved", () => {
  assert.deepEqual(
    workspaceHeaderDownloadState({
      pathname: "/pdf/finish",
      draftUnsavedChanges: false,
    }),
    { hidden: true, disabled: true, reason: null },
  );
  assert.deepEqual(
    workspaceHeaderDownloadState({
      pathname: "/pdf/edit",
      draftUnsavedChanges: true,
    }),
    { hidden: false, disabled: true, reason: "Finish the current edit first" },
  );
  assert.deepEqual(
    workspaceHeaderDownloadState({
      pathname: "/pdf/sign",
      draftUnsavedChanges: false,
    }),
    { hidden: false, disabled: false, reason: null },
  );
  const header = read("components/pdf/workspace/WorkspaceHeader.tsx");
  assert.match(header, /aria-label="Download current PDF revision"/);
  assert.match(header, /disabled=\{downloadState\.disabled \|\| downloadBusy\}/);
  assert.match(header, /useWorkspaceDownload/);
  // Exactly one primary "Download PDF" remains, on Finish.
  const finish = read("components/pdf/workspace/WorkspaceFinish.tsx");
  assert.equal((finish.match(/Download PDF/g) ?? []).length, 1);
  assert.doesNotMatch(header, /Download PDF/);
});

test("unified chrome is client-only, heading-free and storage/network free", () => {
  const header = read("components/pdf/workspace/WorkspaceHeader.tsx");
  const status = read("components/pdf/workspace/WorkspaceStatusBar.tsx");
  const hook = read("components/pdf/workspace/useWorkspaceDownload.ts");
  assert.match(hook, /activeArea: previousArea/);
  for (const source of [header, status, hook]) {
    assert.match(source, /^"use client";/);
    assert.doesNotMatch(
      source,
      /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/,
    );
    assert.doesNotMatch(source, /<h1[\s>]/i);
  }
  // Identity data attributes preserved verbatim for existing e2e.
  for (const attribute of [
    "data-workspace-document-identity",
    "data-workspace-document-filename",
    "data-workspace-document-pages",
    "data-workspace-document-size",
    "data-workspace-document-revision",
    "data-workspace-revision-number",
    "data-workspace-document-full-description",
  ]) {
    assert.match(header, new RegExp(attribute));
  }
  assert.match(header, /aria-label="Workspace tools"/);
  assert.match(header, /aria-label="Revert workspace revision"/);
  assert.match(header, /aria-label="Restore workspace revision"/);
  assert.match(header, /Recent changes/);
  assert.match(header, /Full details/);
});

test("status bar page and zoom/fit controls are real only where a canvas consumes them", () => {
  const status = read("components/pdf/workspace/WorkspaceStatusBar.tsx");
  assert.match(status, /aria-label="Previous page"/);
  assert.match(status, /aria-label="Next page"/);
  assert.match(status, /aria-live="polite"/);
  assert.match(status, /updateViewContext\(\{ currentPageId:/);
  assert.match(status, /data-workspace-view-chip/);
  assert.match(status, /workspaceZoomLabel/);
  assert.match(status, /workspaceFitModeLabel/);
  // Zoom/fit controls exist only behind the consuming-route gate;
  // other routes keep the read-only chip above.
  assert.match(status, /isWorkspaceZoomRoute\(pathname\)/);
  assert.match(status, /aria-label="Zoom in"/);
  assert.match(status, /aria-label="Zoom out"/);
  assert.match(status, /isWorkspaceFitPageRoute\(pathname\)/);
  assert.match(status, /Unsaved draft/);
  assert.match(status, /isWorkspaceStatusRoute\(pathname\)/);
});

test("view context is a separate provider context and Sign is the wired consumer", () => {
  const provider = read(
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
  );
  assert.match(provider, /WorkspaceViewContextState/);
  assert.match(provider, /useWorkspaceViewContext/);
  assert.match(provider, /reconcileWorkspaceViewContext/);
  assert.match(provider, /createWorkspaceViewContext\(pageIds\[0\]/);
  assert.doesNotMatch(provider, /localStorage|sessionStorage|indexedDB/i);

  const sign = read("components/pdf/SignPdfTool.tsx");
  assert.match(sign, /useWorkspaceViewContext/);
  assert.match(sign, /pageOverride/);
  assert.doesNotMatch(sign, /contextDrivenPageRef/);
  assert.match(sign, /updateViewContext\(\{ currentPageId: pageId \}\)/);
  // Sign consumes shared zoom/fit from Batch A.
  assert.match(sign, /signStageWidthPercent/);
});

test("layout stacks header, health, status, shell children, mobile nav exactly once", () => {
  const layout = read("app/pdf/layout.tsx");
  const order = [
    "<WorkspaceHeader />",
    "<WorkspaceDocumentHealth />",
    "<WorkspaceStatusBar />",
    "<WorkspaceShell>{children}</WorkspaceShell>",
    "<WorkspaceMobileNav />",
  ].map((token) => layout.indexOf(token));
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.doesNotMatch(layout, /WorkspaceDocumentIdentity|WorkspaceHistoryControls/);
});

test("mobile identity owns its row and legacy chrome never duplicates the unified header", () => {
  const header = read("components/pdf/workspace/WorkspaceHeader.tsx");
  // Long filename: identity is basis-full on phones, so the filename
  // truncates in its own row instead of squeezing under PDF/metadata.
  assert.match(header, /basis-full items-center gap-2 sm:flex-none sm:basis-56/);
  assert.match(header, /data-workspace-document-filename[\s\S]*?truncate/);
  // Draft history is served by the one header Undo/Redo.
  assert.match(header, /draftHistory\?\.canUndo/);
  assert.match(header, /draftHistory\.undo\(\)/);

  const toolWorkspace = read(
    "components/pdf/workspace/ToolWorkspace.tsx",
  );
  assert.match(toolWorkspace, /export function useUnifiedWorkspaceChrome/);
  assert.match(
    toolWorkspace,
    /Boolean\(workspace\?\.document\) && isWorkspaceHeaderRoute\(pathname\)/,
  );
  assert.match(
    toolWorkspace,
    /if \(unifiedChrome && !preserveUnderUnifiedHeader\) return null;/,
  );
  assert.match(toolWorkspace, /if \(unifiedChrome\) return null;/);

  for (const tool of [
    "components/pdf/OrganizePdfTool.tsx",
    "components/pdf/SignPdfTool.tsx",
    "components/pdf/WatermarkTool.tsx",
  ]) {
    const source = read(tool);
    assert.match(source, /WorkspaceDraftHistoryBinding/, tool);
    assert.match(source, /useUnifiedWorkspaceChrome/, tool);
    assert.match(source, /\{!unifiedChrome \? \(/, tool);
    // Contextual actions stay; only duplicated identity/history hides.
    assert.match(source, /Start new/, tool);
  }
  for (const tool of [
    "components/pdf/PageNumbersTool.tsx",
    "components/pdf/HeaderFooterTool.tsx",
    "components/pdf/CompressPdfTool.tsx",
  ]) {
    assert.match(read(tool), /useUnifiedWorkspaceChrome/, tool);
  }
  // Merge/Split keep their own chrome untouched.
  for (const tool of [
    "components/pdf/MergePdfTool.tsx",
    "components/pdf/SplitPdfTool.tsx",
  ]) {
    assert.doesNotMatch(read(tool), /useUnifiedWorkspaceChrome/, tool);
  }
});

test("Batch D1: header Download shows the verifying busy state and cannot double-fire", () => {
  const header = read("components/pdf/workspace/WorkspaceHeader.tsx");
  const hook = read("components/pdf/workspace/useWorkspaceDownload.ts");
  assert.match(header, /busy: downloadBusy/);
  assert.match(header, /aria-busy=\{downloadBusy \|\| undefined\}/);
  assert.match(header, /downloadBusy \? "Verifying…" : "Download"/);
  assert.match(header, /onClick=\{\(\) => void download\(\)\}/);
  // The hook itself refuses a second concurrent attempt.
  assert.match(hook, /if \(!document \|\| busyRef\.current\) return false;/);
});
