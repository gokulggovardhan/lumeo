import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("confirm dialog is an accessible alertdialog with Stay as the safe default", () => {
  const dialog = read("components/pdf/workspace/WorkspaceConfirmDialog.tsx");
  assert.match(dialog, /role="alertdialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /aria-labelledby=\{titleId\}/);
  assert.match(dialog, /aria-describedby=\{bodyId\}/);
  // Stay is rendered first and default-focused; proceed is never default.
  assert.ok(dialog.indexOf("Stay") < dialog.indexOf("proceedOptions.map"));
  assert.match(dialog, /stayRef\.current\?\.focus\(\)/);
  assert.match(dialog, /ref=\{stayRef\}/);
  // Escape and backdrop both mean Stay.
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /event\.target === event\.currentTarget\) onStay\(\)/);
  // Focus trap + focus return to the invoker.
  assert.match(dialog, /event\.key !== "Tab"/);
  assert.match(dialog, /invoker\?\.isConnected\) invoker\.focus\(\)/);
  // Above the mobile nav (z-50) with safe-area padding on every edge.
  assert.match(dialog, /z-\[80\]/);
  for (const edge of ["top", "bottom", "left", "right"]) {
    assert.match(dialog, new RegExp(`safe-area-inset-${edge}`));
  }
  // Copy single-sourced from the compatibility model; touch targets.
  assert.match(dialog, /WORKSPACE_COMPATIBILITY_COPY/);
  assert.match(dialog, /min-h-11/);
  assert.doesNotMatch(dialog, /localStorage|sessionStorage|indexedDB|fetch\(/);
});
