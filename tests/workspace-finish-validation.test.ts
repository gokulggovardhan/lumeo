import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assessFinishBytes,
  classifyFinishParseError,
  hasPdfMagic,
  measuredFinishReduction,
  validateFinishPdf,
} from "../lib/pdf/workspace/finishValidation.ts";
import type { WorkspaceOperation } from "../lib/pdf/workspace/model.ts";

const read = (path: string) => readFileSync(path, "utf8");

function pdfBytes(length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]); // %PDF-1.7
  return bytes;
}

test("pure assessor rejects empty, size mismatch, non-PDF and page mismatch in order", () => {
  const base = {
    byteLength: 64,
    expectedByteLength: 64,
    magicOk: true,
    parsedPageCount: 2,
    expectedPageCount: 2,
  };
  assert.deepEqual(assessFinishBytes(base), { ok: true, pageCount: 2 });
  assert.deepEqual(assessFinishBytes({ ...base, byteLength: 0 }), {
    ok: false,
    reason: "empty",
  });
  assert.deepEqual(assessFinishBytes({ ...base, expectedByteLength: 0 }), {
    ok: false,
    reason: "empty",
  });
  assert.deepEqual(assessFinishBytes({ ...base, byteLength: 63 }), {
    ok: false,
    reason: "size-mismatch",
  });
  assert.deepEqual(assessFinishBytes({ ...base, magicOk: false }), {
    ok: false,
    reason: "not-pdf",
  });
  assert.deepEqual(assessFinishBytes({ ...base, parsedPageCount: 3 }), {
    ok: false,
    reason: "page-count-mismatch",
  });
  assert.deepEqual(assessFinishBytes({ ...base, parsedPageCount: 0 }), {
    ok: false,
    reason: "page-count-mismatch",
  });
  // Pre-flight (no parse yet) passes only the cheap checks.
  assert.equal(
    assessFinishBytes({ ...base, parsedPageCount: null }).ok,
    true,
  );
  assert.equal(hasPdfMagic(pdfBytes()), true);
  assert.equal(hasPdfMagic(new Uint8Array([0x25, 0x50, 0x44])), false);
  assert.equal(
    hasPdfMagic(new TextEncoder().encode("<html>not a pdf</html>")),
    false,
  );
});

test("validateFinishPdf verifies a copy: parser detachment cannot corrupt the download bytes", async () => {
  const original = pdfBytes();
  const snapshot = [...original];
  let cleanedUp = false;
  const result = await validateFinishPdf(
    original,
    { byteLength: 64, pageCount: 2 },
    {
      openDocument: async (data) => {
        // Simulate pdf.js detaching/mutating the buffer it owns.
        data.fill(0);
        return {
          numPages: 2,
          cleanup: () => {
            cleanedUp = true;
          },
        };
      },
    },
  );
  assert.deepEqual(result, { ok: true, pageCount: 2 });
  assert.deepEqual([...original], snapshot);
  assert.equal(cleanedUp, true);
});

test("validateFinishPdf fails closed on corrupt, mismatched and encrypted payloads", async () => {
  const expected = { byteLength: 64, pageCount: 2 };
  // Corrupt: magic/size pass, the parser rejects.
  assert.deepEqual(
    await validateFinishPdf(pdfBytes(), expected, {
      openDocument: async () => {
        throw new Error("Invalid PDF structure");
      },
    }),
    { ok: false, reason: "unreadable" },
  );
  // Page-count mismatch from the re-parse.
  assert.deepEqual(
    await validateFinishPdf(pdfBytes(), expected, {
      openDocument: async () => ({ numPages: 5, cleanup: () => {} }),
    }),
    { ok: false, reason: "page-count-mismatch" },
  );
  // Encrypted/password rejection is its own defect class.
  const passwordError = new Error("No password given");
  passwordError.name = "PasswordException";
  assert.deepEqual(
    await validateFinishPdf(pdfBytes(), expected, {
      openDocument: async () => {
        throw passwordError;
      },
    }),
    { ok: false, reason: "encrypted" },
  );
  assert.equal(classifyFinishParseError(passwordError), "encrypted");
  assert.equal(
    classifyFinishParseError(new Error("document is encrypted")),
    "encrypted",
  );
  assert.equal(
    classifyFinishParseError(new Error("bad xref")),
    "unreadable",
  );
  // Cheap rejections never reach the parser.
  let opened = false;
  const opener = async () => {
    opened = true;
    return { numPages: 2, cleanup: () => {} };
  };
  assert.deepEqual(
    await validateFinishPdf(new Uint8Array(0), expected, {
      openDocument: opener,
    }),
    { ok: false, reason: "empty" },
  );
  assert.deepEqual(
    await validateFinishPdf(pdfBytes(32), expected, {
      openDocument: opener,
    }),
    { ok: false, reason: "size-mismatch" },
  );
  const notPdf = pdfBytes();
  notPdf[0] = 0x3c; // <
  assert.deepEqual(
    await validateFinishPdf(notPdf, expected, { openDocument: opener }),
    { ok: false, reason: "not-pdf" },
  );
  assert.equal(opened, false);
});

test("validateFinishPdf times out fail-closed and destroys the late document", async () => {
  type OpenResolver = (doc: {
    numPages: number;
    cleanup: () => void;
  }) => void;
  let resolveOpen: OpenResolver | null = null;
  let cleanedUp = false;
  const result = await validateFinishPdf(
    pdfBytes(),
    { byteLength: 64, pageCount: 2 },
    {
      timeoutMs: 10,
      openDocument: () =>
        new Promise((resolve) => {
          resolveOpen = resolve;
        }),
    },
  );
  assert.deepEqual(result, { ok: false, reason: "timeout" });
  assert.ok(resolveOpen);
  (resolveOpen as OpenResolver)({
    numPages: 2,
    cleanup: () => {
      cleanedUp = true;
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(cleanedUp, true);
});

function operation(
  type: string,
  parameters: Record<string, unknown> = {},
): WorkspaceOperation {
  return {
    id: `${type}-${Math.random()}`,
    type,
    area: "optimize",
    description: type,
    scope: { kind: "document" },
    parameters,
    undoable: true,
    affectsPreview: true,
    affectsExport: true,
    flow: { eligible: true, version: 1 },
  };
}

test("measured reduction shows only applied compress output still equal to the revision", () => {
  const compress = operation("optimize.compress", {
    mode: "quality",
    profile: "balanced",
    originalBytes: 1_000_000,
    outputBytes: 600_000,
  });
  assert.deepEqual(measuredFinishReduction([compress], 1, 600_000), {
    originalBytes: 1_000_000,
    outputBytes: 600_000,
    percent: 40,
  });
  // Bytes changed since compressing: no figure, ever.
  assert.equal(measuredFinishReduction([compress], 1, 600_001), null);
  // Undone compress (outside the history cursor): no figure.
  assert.equal(measuredFinishReduction([compress], 0, 600_000), null);
  // No compress operation: origin-vs-current is never savings.
  assert.equal(
    measuredFinishReduction([operation("pages.delete")], 1, 600_000),
    null,
  );
  // Growth or a reduction that rounds to 0% is not shown.
  const grew = operation("optimize.compress", {
    originalBytes: 500_000,
    outputBytes: 600_000,
  });
  assert.equal(measuredFinishReduction([grew], 1, 600_000), null);
  const tiny = operation("optimize.compress", {
    originalBytes: 600_100,
    outputBytes: 600_000,
  });
  assert.equal(measuredFinishReduction([tiny], 1, 600_000), null);
  // Malformed parameters never produce a figure.
  const malformed = operation("optimize.compress", {
    originalBytes: "1000000",
    outputBytes: 600_000,
  });
  assert.equal(measuredFinishReduction([malformed], 1, 600_000), null);
  // A later compress supersedes an earlier one.
  const second = operation("optimize.compress", {
    originalBytes: 600_000,
    outputBytes: 450_000,
  });
  assert.deepEqual(
    measuredFinishReduction([compress, second], 2, 450_000),
    { originalBytes: 600_000, outputBytes: 450_000, percent: 25 },
  );
  assert.equal(
    measuredFinishReduction([compress, second], 2, 600_000),
    null,
  );
});

test("download hook validates before click, analytics and success; stale aborts silently", () => {
  const hook = read("components/pdf/workspace/useWorkspaceDownload.ts");
  const validateAt = hook.indexOf("await validateFinishPdf(");
  const staleAt = hook.indexOf("if (isStale())", validateAt);
  const startedAt = hook.indexOf('"workspace_download_started"');
  const clickAt = hook.indexOf("link.click()");
  const completedAt = hook.indexOf('"workspace_completed"');
  assert.ok(validateAt >= 0, "validation call missing");
  assert.ok(staleAt > validateAt, "stale guard must follow validation");
  assert.ok(startedAt > staleAt, "started analytics only after validation");
  assert.ok(clickAt > startedAt, "click only after validation");
  assert.ok(completedAt > clickAt, "completed only after click");
  // Failure path: no success outcome, plain copy, export failed.
  assert.match(hook, /Could not verify this PDF, so the download was not started/);
  assert.match(hook, /downloaded: false/);
  assert.match(hook, /failWorkspaceExport\(exporting\)/);
  // Busy is a real guard, not just a label: ref + state.
  assert.match(hook, /busyRef\.current/);
  assert.match(hook, /return \{ download, error, downloaded, resetDownloaded, busy \}/);
  // The exact download File bytes are what get verified.
  assert.match(hook, /await file\.arrayBuffer\(\)/);
  assert.match(hook, /byteLength: document\.revision\.byteLength/);
  assert.match(hook, /pageCount: document\.revision\.pageCount/);
  // C2 honesty wrapper preserved: dialog first, validation inside the
  // async performDownload it proceeds to (never before the dialog).
  assert.match(hook, /requestWorkspaceAction\(\{ kind: "download" \}/);
  assert.match(hook, /performed = performDownload\(requestedName\)/);
  assert.match(
    hook,
    /const performDownload = useCallback\(\s*async \(requestedName\?: string\): Promise<boolean>/,
  );
});
