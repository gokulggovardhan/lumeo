import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
test("native unload protection follows existing Workspace state, not standalone tools or new storage", () => {
  const layout = readFileSync("app/pdf/layout.tsx", "utf8");
  const guard = readFileSync("components/pdf/workspace/WorkspaceBeforeUnloadProtection.tsx", "utf8");
  assert.match(layout, /<WorkspaceDocumentProvider>/);
  assert.match(layout, /<WorkspaceBeforeUnloadProtection \/>/);
  assert.match(guard, /useWorkspaceDocument\(\)/);
  assert.match(guard, /document\?\.session\.state\.hasUnsavedChanges \?\? false/);
  assert.match(guard, /\|\| draftUnsavedChanges/);
  assert.match(guard, /if \(!hasUnsavedChanges\) return;/);
  assert.match(guard, /window\.addEventListener\("beforeunload", onBeforeUnload\)/);
  assert.match(guard, /event\.preventDefault\(\)/);
  assert.match(guard, /event\.returnValue = ""/);
  assert.match(guard, /window\.removeEventListener\("beforeunload", onBeforeUnload\)/);
  assert.match(guard, /\[hasUnsavedChanges\]/);
  const provider = readFileSync("components/pdf/workspace/WorkspaceDocumentProvider.tsx", "utf8");
  const binding = readFileSync("components/pdf/workspace/WorkspaceDocumentBinding.tsx", "utf8");
  assert.match(provider, /draftUnsavedChanges: boolean/);
  assert.match(binding, /reportDraftState\(\{ area, documentId: document\.id, state: draftState \}\)/);
  assert.match(binding, /clearDraftReport\(identityRef\.current\.area, identityRef\.current\.documentId\)/);
  for (const file of ["OrganizePdfTool", "EditPdfTool", "SignPdfTool"]) {
    assert.match(readFileSync(`components/pdf/${file}.tsx`, "utf8"), /draftState=\{/);
  }
  assert.doesNotMatch(guard, /localStorage|sessionStorage|indexedDB|fetch\(|confirm\(|alert\(|prompt\(/);
});

test("Workspace exports clear unsaved state only on successful completion", () => {
  const source = readFileSync("lib/pdf/workspace/session.ts", "utf8");
  assert.match(source, /hasUnsavedChanges: false/);
  assert.match(source, /hasUnsavedChanges: history\.cursor > 0/);
  assert.match(source, /lifecycle === "exported" \? false : session\.state\.hasUnsavedChanges/);
  assert.match(source, /export function completeWorkspaceExport/);
  assert.match(source, /export function failWorkspaceExport/);
});

test("internal guard navigation never triggers beforeunload (no double prompt)", () => {
  // The C2 internal-navigation guard and the browser-exit guard are
  // separate mechanisms: only the protection component may listen for
  // beforeunload, and guarded callers must not dispatch it.
  for (const path of [
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
    "components/pdf/workspace/WorkspaceHeader.tsx",
    "components/pdf/workspace/WorkspaceMobileNav.tsx",
    "components/pdf/workspace/WorkspaceFinish.tsx",
    "components/pdf/workspace/WorkspaceConfirmDialog.tsx",
    "components/pdf/workspace/useWorkspaceDownload.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /addEventListener\("beforeunload"/, path);
    assert.doesNotMatch(source, /dispatchEvent\([^)]*beforeunload/, path);
  }
  const provider = readFileSync(
    "components/pdf/workspace/WorkspaceDocumentProvider.tsx",
    "utf8",
  );
  assert.match(provider, /requestWorkspaceAction/);
  assert.match(provider, /assessWorkspaceGuard/);
});
