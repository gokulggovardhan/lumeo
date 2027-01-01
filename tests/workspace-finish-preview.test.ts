import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("Finish preview renders current-or-first page, bounded, generation-guarded, non-blocking", () => {
  const preview = read(
    "components/pdf/workspace/WorkspaceFinishPreview.tsx",
  );
  const finish = read("components/pdf/workspace/WorkspaceFinish.tsx");

  // Mounted exactly once on Finish; client-only; no storage/network.
  assert.equal((finish.match(/<WorkspaceFinishPreview \/>/g) ?? []).length, 1);
  assert.match(preview, /^"use client";/);
  assert.doesNotMatch(
    preview,
    /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/,
  );
  assert.doesNotMatch(preview, /<h1[\s>]/i);

  // Current page from view context with first-page fallback, resolved
  // against visible (non-deleted) pages only.
  assert.match(preview, /useWorkspaceViewContext/);
  assert.match(preview, /workspacePagePosition\(/);
  assert.match(preview, /viewContext\.currentPageId/);
  assert.match(preview, /!page\.deleted/);

  // Bounded render: dimension + pixel-budget clamps, render timeout,
  // copy before pdf.js so revision bytes cannot be detached.
  assert.match(preview, /clampRenderScaleToMaxDimension\(/);
  assert.match(preview, /clampRenderScaleToPixelBudget\(/);
  assert.match(preview, /renderPageWithTimeout\(renderTask, pageIndex \+ 1\)/);
  assert.match(preview, /new Uint8Array\(revisionBytes\)\.slice\(\)/);
  assert.match(preview, /openPdfJsDocument\(copy\)/);

  // Generation guard discards stale renders; blob URL revoked and
  // canvas zeroed on replace/unmount; render task cancelled.
  assert.match(preview, /generationRef\.current === generationNumber/);
  assert.match(preview, /preview\.generation === generation/);
  assert.match(preview, /URL\.revokeObjectURL\(objectUrl\)/);
  assert.match(preview, /canvas\.width = 0/);
  assert.match(preview, /renderTask\?\.cancel\(\)/);
  assert.match(preview, /pdfDocument\.cleanup\(\)/);

  // Failure is a quiet placeholder, never a download blocker, and the
  // image is decorative with the page label as text.
  assert.match(preview, /Preview unavailable for this PDF/);
  assert.match(preview, /alt=""/);
  assert.match(preview, /Page \{pageIndex \+ 1\} of \{pageCount\}/);
  assert.match(preview, /data-workspace-finish-preview/);
  // The preview never touches the download sequence.
  assert.doesNotMatch(preview, /useWorkspaceDownload|link\.click|createObjectURL\(file\)/);
});

test("Finish busy state, verified copy and measured-reduction line are wired", () => {
  const finish = read("components/pdf/workspace/WorkspaceFinish.tsx");
  assert.match(finish, /disabled=\{busy\}/);
  assert.match(finish, /aria-busy=\{busy \|\| undefined\}/);
  assert.match(finish, /busy \? "Verifying…" : "Download PDF"/);
  assert.match(
    finish,
    /Verified — download prepared\. Your workspace stays open\./,
  );
  // Reduction figure comes only from the measured helper, rendered
  // with both measured sizes and the computed percent.
  assert.match(finish, /measuredFinishReduction\(/);
  assert.match(finish, /data-workspace-finish-reduction/);
  assert.match(finish, /Compressed from \{formatBytes\(reduction\.originalBytes\)\}/);
  assert.doesNotMatch(finish, /origin\.byteLength/);
});
