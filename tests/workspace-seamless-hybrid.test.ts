import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("hybrid entry exposes upload-once Workspace without removing quick tools", () => {
  const workspaceRoute = read("app/pdf/page.tsx");
  const workspaceStart = read(
    "components/pdf/workspace/WorkspaceStart.tsx",
  );
  const home = read("app/page.tsx");
  const menu = read("components/public/PublicPdfToolsMenuClient.tsx");

  assert.match(workspaceRoute, /WorkspaceStart/);
  assert.doesNotMatch(workspaceRoute, /redirect\(/);
  assert.match(workspaceRoute, /canonical: "\/pdf"/);
  assert.match(workspaceStart, /Upload one PDF to start/);
  assert.match(workspaceStart, /startDocument/);
  assert.match(workspaceStart, /continueCurrent/);
  assert.match(workspaceStart, /Browse all PDF tools/);
  assert.match(home, /href="\/pdf"/);
  assert.match(home, /Start PDF Workspace/);
  assert.match(home, /href="\/pdf-tools"/);
  assert.match(home, /Explore PDF tools/);
  assert.match(menu, /Start PDF Workspace/);
});

test("validated first uploads bind directly to the shared Workspace", () => {
  const binder = read(
    "components/pdf/workspace/WorkspaceDocumentBinding.tsx",
  );
  const provider = read(
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
  );

  assert.match(binder, /adoptDocument/);
  assert.match(provider, /const adoptDocument = useCallback/);
  assert.match(provider, /createWorkspaceRuntimeFromSession/);

  for (const path of [
    "components/pdf/EditPdfTool.tsx",
    "components/pdf/OrganizePdfTool.tsx",
    "components/pdf/WatermarkTool.tsx",
    "components/pdf/PageNumbersTool.tsx",
    "components/pdf/HeaderFooterTool.tsx",
    "components/pdf/SignPdfTool.tsx",
    "components/pdf/CompressPdfTool.tsx",
  ]) {
    assert.match(read(path), /WorkspaceDocumentBinding/);
  }
});

test("same-document upload binding cannot overwrite an intentional Workspace navigation", () => {
  const provider = read(
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
  );

  assert.match(
    provider,
    /if \(current && continuesCurrentDocument\) \{[\s\S]*?return current;[\s\S]*?\}/,
  );
  assert.doesNotMatch(
    provider,
    /if \(current && continuesCurrentDocument\) \{[\s\S]*?setWorkspaceArea\(current\.session, input\.area\)/,
  );
});

test("successful tool results auto-materialize before cross-tool navigation", () => {
  const continuation = read(
    "components/pdf/workspace/ContinueWithPdf.tsx",
  );
  const provider = read(
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
  );

  assert.match(continuation, /syncRevision/);
  assert.match(continuation, /useEffect/);
  assert.match(provider, /const syncRevision = useCallback/);
  assert.match(provider, /matchesMaterializedRevision/);
  assert.match(provider, /replaceCurrentWorkspaceCheckpoint/);
  assert.match(provider, /appendWorkspaceCheckpoint/);
});

test("desktop and mobile keep persistent tool navigation after one upload", () => {
  const desktop = read(
    "components/pdf/workspace/WorkspaceHeader.tsx",
  );
  const presentation = read("lib/pdf/workspace/presentation.ts");
  const mobile = read(
    "components/pdf/workspace/WorkspaceMobileNav.tsx",
  );

  // Unified header primary nav: Edit/Pages/Sign/Add/Finish. Compress
  // leaves the desktop primary nav but stays in mobile More (below)
  // and in the continuation targets.
  for (const label of ["Edit", "Pages", "Sign", "Add", "Compress", "Finish"]) {
    assert.match(presentation, new RegExp(`label: "${label}"`));
  }
  assert.match(presentation, /WORKSPACE_HEADER_NAV_AREAS/);
  assert.doesNotMatch(
    presentation.match(/WORKSPACE_HEADER_NAV_AREAS[^;]+;/)?.[0] ?? "",
    /optimize/,
  );
  assert.match(desktop, /WORKSPACE_HEADER_NAV/);
  assert.match(desktop, /continueCurrent\(area\)/);
  assert.match(mobile, /label: "Compress"/);
  assert.match(mobile, /continueCurrent\(area\)/);
  assert.match(mobile, />\s*Finish\s*</);
});

test("hybrid synchronization remains browser-memory only", () => {
  const sources = [
    read("components/pdf/workspace/WorkspaceDocumentProvider.tsx"),
    read("components/pdf/workspace/WorkspaceDocumentBinding.tsx"),
    read("components/pdf/workspace/ContinueWithPdf.tsx"),
    read("components/pdf/workspace/WorkspaceStart.tsx"),
  ].join("\n");

  for (const forbidden of [
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "OPFS",
    "XMLHttpRequest",
    "navigator.sendBeacon",
  ]) {
    assert.doesNotMatch(sources, new RegExp(forbidden, "i"));
  }
});
