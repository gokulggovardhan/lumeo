import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("native PDF matching cannot publish an early fallback before PDF.js detection has finished", () => {
  const source = readFileSync("components/pdf/EditPdfTool.tsx", "utf8");
  const start = source.indexOf("// Phase 9.1: matches each run the effect above detected");
  const dependencies = source.indexOf("  }, [pdf, pdfLibDoc, editEngine", start);
  assert.ok(start >= 0 && dependencies > start, "Expected active native match effect and dependency list");
  const effect = source.slice(start, dependencies + 220);

  assert.match(
    effect,
    /!\s*textDetectionCurrent\s*\|\|/,
    "A pending PDF.js extraction must not authorize native fallback matching",
  );
  assert.match(
    effect,
    /\[\s*pdf,\s*pdfLibDoc,\s*editEngine,\s*pageIndex,\s*detectedTextRuns,\s*textDetectionCurrent,/,
    "Native matching must rerun when the exact PDF.js detection revision becomes current",
  );
  assert.match(
    effect,
    /if\s*\(runs\.length\s*===\s*0\)\s*\{/,
    "Preserve native-only fallback when PDF.js has actually finished with zero runs",
  );
  assert.match(
    source,
    /textDetectionRevision\?\.bytes\s*===\s*pdf\?\.bytes\s*&&\s*textDetectionRevision\?\.pageIndex\s*===\s*pageIndex/,
    "The readiness gate must be tied to exact source bytes and page",
  );
});

test("extraction error is never stamped current or written as zero runs (#702)", () => {
  const source = readFileSync("components/pdf/EditPdfTool.tsx", "utf8");

  // textDetectionCurrent excludes the error status, so every existing
  // consumer (matching gate, overlays, empty card, redaction) stays closed.
  assert.match(
    source,
    /canStampDetectionCurrent\(textDetectionRevision\.status\)/,
    "Current detection must require a completed (ok/empty) status",
  );
  assert.match(
    source,
    /textDetectionRevision\?\.status === "error"/,
    "Terminal error must be separately derivable for the honest error card",
  );

  // Effect C stamps provenance from the tri-state outcome, bounded by the
  // shared runner, with the manual-retry nonce in its dependency list.
  const effectStart = source.indexOf("await runTextExtractionAttempts");
  assert.ok(effectStart >= 0, "Effect C must use the bounded extraction runner");
  const effect = source.slice(effectStart, effectStart + 6000);
  assert.match(effect, /status: "error"/, "Failure stamps error provenance");
  assert.match(effect, /status: outcome\.kind/, "Success stamps ok/empty provenance");
  assert.doesNotMatch(
    effect,
    /setPdfJsDetectedRunCount\(0\)/,
    "Failure must not write a zero run count as evidence",
  );
  assert.match(
    source,
    /\}, \[pdf, pageIndex, docReady, textDetectionRetryNonce\]\);/,
    "Manual Retry nonce must re-run exactly one bounded cycle",
  );
  assert.doesNotMatch(
    effect,
    /while\s*\(true\)|setInterval/,
    "No unbounded or timer-based retry may exist in Effect C",
  );

  // Honest UI: distinct error card + Retry, never "No editable text found"
  // for a failure, and capability/health zero-consumption is suppressed.
  assert.match(source, /data-edit-text-extraction-error/);
  assert.match(source, /data-edit-text-extraction-retry/);
  assert.match(
    source,
    /pageTextCapability\.category === "SCANNED_IMAGE" &&[\s\S]{0,420}textDetectionCurrent\s*\) \{/,
    "Scanned health must wait for settled ok/empty detection, never pre-settle or on error",
  );
  assert.doesNotMatch(
    source,
    /setTextDetectionRetryNonce\(0\)/,
    "Nonce resets on page/document change would start a second extraction cycle",
  );
});
