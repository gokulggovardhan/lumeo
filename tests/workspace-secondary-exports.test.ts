import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  exportSecondaryImages,
  exportSecondaryText,
  exportSecondaryWord,
  INITIAL_SECONDARY_EXPORT_STATE,
  isSecondarySnapshotCurrent,
  secondaryExportReducer,
  secondaryExportStem,
  secondaryImagesWarning,
  secondaryImagesZipFileName,
  secondaryTextFileName,
  secondaryWordFileName,
  type SecondaryExportSnapshot,
  type SecondaryImagesDeps,
  type SecondaryTextDeps,
} from "../lib/pdf/workspace/secondaryExports.ts";

type TextEngineModule = Awaited<
  ReturnType<NonNullable<SecondaryTextDeps["loadEngine"]>>
>;
type ImagesEngineModule = Awaited<
  ReturnType<NonNullable<SecondaryImagesDeps["loadEngine"]>>
>;
type ZipModule = Awaited<ReturnType<NonNullable<SecondaryImagesDeps["loadZip"]>>>;

const read = (path: string) => readFileSync(path, "utf8");
const cast = <T,>(value: unknown): T => value as T;

const SNAPSHOT: SecondaryExportSnapshot = {
  documentId: "doc-1",
  revisionNumber: 3,
};

// A stand-in workspace runtime: side-exports must never mutate the
// revision, history, checkpoints, cursor, or lifecycle — on success,
// failure, cancel, or stale discard, for all three formats.
function fakeRuntime() {
  return {
    id: "doc-1",
    revision: {
      number: 3,
      fileName: "report.pdf",
      byteLength: 8,
      pageCount: 2,
      bytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]).buffer,
    },
    session: {
      state: { activeArea: "export", historyCursor: 1, lifecycle: "ready" },
      history: { operations: [{ description: "Rotated pages" }] },
      checkpoints: [{ revision: 0 }, { revision: 3 }],
    },
  };
}

function runtimeFingerprint(runtime: ReturnType<typeof fakeRuntime>): string {
  return JSON.stringify(runtime, (key, value) =>
    value instanceof ArrayBuffer ? [...new Uint8Array(value)] : value,
  );
}

function downloadSpy() {
  const downloads: Array<{ blob: Blob; fileName: string }> = [];
  return {
    downloads,
    download: (blob: Blob, fileName: string) =>
      downloads.push({ blob, fileName }),
  };
}

function baseInput(
  runtime: ReturnType<typeof fakeRuntime>,
  spy: ReturnType<typeof downloadSpy>,
  overrides: Record<string, unknown> = {},
) {
  return {
    // Caller-owned copy, exactly like workspaceRuntimeBytes().
    bytes: runtime.revision.bytes.slice(0),
    stem: "report",
    snapshot: SNAPSHOT,
    getCurrentSnapshot: () => SNAPSHOT,
    download: spy.download,
    ...overrides,
  };
}

test("filename rules: stem from Finish name, unicode kept, empty falls back", () => {
  assert.equal(secondaryExportStem("report.pdf"), "report");
  assert.equal(secondaryExportStem("My Report.PDF"), "my-report");
  assert.equal(secondaryExportStem("résumé final.pdf"), "résumé-final");
  assert.equal(secondaryExportStem(""), "lumeo-finished");
  assert.equal(secondaryExportStem(".pdf"), "lumeo-finished");
  assert.equal(secondaryExportStem('a/b:c*d?.pdf'), "a-b-c-d");
  assert.equal(secondaryTextFileName("report"), "report-text.txt");
  assert.equal(secondaryImagesZipFileName("report"), "report-pages.zip");
  assert.equal(secondaryWordFileName("report"), "report.docx");
});

test("JPG warning only above the standalone 150-page / 40MB thresholds", () => {
  assert.equal(secondaryImagesWarning({ pageCount: 150, byteLength: 40 * 1024 * 1024 }), null);
  assert.match(
    secondaryImagesWarning({ pageCount: 151, byteLength: 10 }) ?? "",
    /151 pages.*held in memory.*Continue anyway\?/,
  );
  assert.match(
    secondaryImagesWarning({ pageCount: 2, byteLength: 40 * 1024 * 1024 + 1 }) ?? "",
    /large file.*held in memory/,
  );
});

test("snapshot guard requires same document and revision", () => {
  assert.equal(isSecondarySnapshotCurrent(SNAPSHOT, SNAPSHOT), true);
  assert.equal(
    isSecondarySnapshotCurrent(SNAPSHOT, { documentId: "doc-1", revisionNumber: 4 }),
    false,
  );
  assert.equal(
    isSecondarySnapshotCurrent(SNAPSHOT, { documentId: "doc-2", revisionNumber: 3 }),
    false,
  );
  assert.equal(isSecondarySnapshotCurrent(SNAPSHOT, null), false);
});

test("busy state machine: one export at a time, warning then start", () => {
  let state = INITIAL_SECONDARY_EXPORT_STATE;
  state = secondaryExportReducer(state, {
    type: "warn",
    kind: "images",
    snapshot: SNAPSHOT,
    warning: "large",
  });
  assert.equal(state.phase, "warning");
  // Another format cannot start while the warning is up.
  const refused = secondaryExportReducer(state, {
    type: "start",
    kind: "text",
    snapshot: SNAPSHOT,
    progress: "x",
  });
  assert.equal(refused, state);
  state = secondaryExportReducer(state, {
    type: "start",
    kind: "images",
    snapshot: SNAPSHOT,
    progress: "Rendering…",
  });
  assert.equal(state.phase, "running");
  // Double-click / second format refused while running.
  assert.equal(
    secondaryExportReducer(state, {
      type: "start",
      kind: "images",
      snapshot: SNAPSHOT,
      progress: "again",
    }),
    state,
  );
  state = secondaryExportReducer(state, {
    type: "progress",
    progress: "Rendering page 1 of 2.",
  });
  assert.equal(state.progress, "Rendering page 1 of 2.");
  state = secondaryExportReducer(state, {
    type: "finish",
    outcome: { status: "cancelled", detail: "Export cancelled." },
  });
  assert.equal(state.phase, "idle");
  assert.equal(state.outcome?.status, "cancelled");
  assert.equal(
    secondaryExportReducer(state, { type: "reset" }),
    INITIAL_SECONDARY_EXPORT_STATE,
  );
});

// --- Text ---

function textEngine(result: {
  pageTexts: string[];
  unreadablePages?: number[];
}) {
  return async () =>
    cast<TextEngineModule>({
      extractPdfText: async (bytes: ArrayBuffer) => {
        // Simulate pdf.js detaching/mutating the copy it owns.
        new Uint8Array(bytes).fill(0);
        return {
          pageTexts: result.pageTexts,
          unreadablePages: result.unreadablePages ?? [],
          pageCount: result.pageTexts.length,
        };
      },
      isEncryptedPdfError: (error: unknown) =>
        error instanceof Error && /password|encrypt/i.test(error.message),
    });
}

test("text export downloads .txt, discloses unreadable pages, never mutates", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);
  const spy = downloadSpy();
  const outcome = await exportSecondaryText(baseInput(runtime, spy), {
    loadEngine: textEngine({
      pageTexts: ["Hello", "[This page could not be read]"],
      unreadablePages: [2],
    }),
  });
  assert.equal(outcome.status, "downloaded");
  assert.equal(spy.downloads[0].fileName, "report-text.txt");
  const content = await spy.downloads[0].blob.text();
  assert.match(content, /--- Page 1 ---\nHello/);
  assert.match(outcome.detail, /1 page could not be read/);
  assert.equal(runtimeFingerprint(runtime), before);
});

test("empty text is honest: no download, scanned-image copy, never mutates", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);
  const spy = downloadSpy();
  const outcome = await exportSecondaryText(baseInput(runtime, spy), {
    loadEngine: textEngine({ pageTexts: ["", "  "] }),
  });
  assert.equal(outcome.status, "empty-text");
  assert.match(outcome.detail, /No selectable text found — this PDF may be scanned images\./);
  assert.equal(spy.downloads.length, 0);
  assert.equal(runtimeFingerprint(runtime), before);
});

test("text failure, cancel and stale discard download nothing, never mutate", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);

  const failSpy = downloadSpy();
  const failed = await exportSecondaryText(baseInput(runtime, failSpy), {
    loadEngine: async () =>
      cast<TextEngineModule>({
        extractPdfText: async () => {
          throw new Error("No password given");
        },
        isEncryptedPdfError: () => true,
      }),
  });
  assert.equal(failed.status, "failed");
  assert.match(failed.detail, /password-protected or encrypted/);
  assert.equal(failSpy.downloads.length, 0);

  const cancelSpy = downloadSpy();
  const controller = new AbortController();
  controller.abort();
  const cancelled = await exportSecondaryText(
    baseInput(runtime, cancelSpy, { signal: controller.signal }),
    { loadEngine: textEngine({ pageTexts: ["Hello"] }) },
  );
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelSpy.downloads.length, 0);

  const staleSpy = downloadSpy();
  const stale = await exportSecondaryText(
    baseInput(runtime, staleSpy, {
      getCurrentSnapshot: () => ({ documentId: "doc-1", revisionNumber: 4 }),
    }),
    { loadEngine: textEngine({ pageTexts: ["Hello"] }) },
  );
  assert.equal(stale.status, "stale");
  assert.match(stale.detail, /changed while exporting/);
  assert.equal(staleSpy.downloads.length, 0);

  assert.equal(runtimeFingerprint(runtime), before);
});

// --- Images ---

function imagesEngine(pageCount: number) {
  return async () =>
    cast<ImagesEngineModule>({
      renderPdfPagesToImages: async (
        _bytes: ArrayBuffer,
        options: { singlePageFileName?: string; dpi: number; quality: number },
      ) => {
        assert.equal(options.dpi, 150);
        assert.equal(options.quality, 0.85);
        return Array.from({ length: pageCount }, (_, index) => ({
          page: index + 1,
          url: `blob:page-${index + 1}`,
          blob: new Blob([`jpg-${index + 1}`], { type: "image/jpeg" }),
          fileName:
            pageCount === 1
              ? options.singlePageFileName
              : `report-page-${index + 1}.jpg`,
          size: 5,
        }));
      },
    });
}

function fakeZip(fail = false) {
  const files: string[] = [];
  return {
    files,
    loadZip: async () =>
      cast<ZipModule>({
        default: class {
          file(name: string) {
            files.push(name);
          }
          async generateAsync() {
            if (fail) throw new Error("zip failed");
            return new Blob(["zip-bytes"], { type: "application/zip" });
          }
        },
      }),
  };
}

test("single-page JPG downloads one page-suffixed file, never mutates", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);
  const spy = downloadSpy();
  const revoked: string[] = [];
  const outcome = await exportSecondaryImages(
    { ...baseInput(runtime, spy), pageCount: 1 },
    {
      loadEngine: imagesEngine(1),
      revokeObjectUrl: (url) => revoked.push(url),
    },
  );
  assert.equal(outcome.status, "downloaded");
  assert.equal(spy.downloads[0].fileName, "report-page-1.jpg");
  assert.deepEqual(revoked, ["blob:page-1"]);
  assert.equal(runtimeFingerprint(runtime), before);
});

test("multi-page JPG downloads one ZIP of page images, never mutates", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);
  const spy = downloadSpy();
  const zip = fakeZip();
  const revoked: string[] = [];
  const outcome = await exportSecondaryImages(
    { ...baseInput(runtime, spy), pageCount: 2 },
    {
      loadEngine: imagesEngine(2),
      loadZip: zip.loadZip,
      revokeObjectUrl: (url) => revoked.push(url),
    },
  );
  assert.equal(outcome.status, "downloaded");
  assert.equal(spy.downloads[0].fileName, "report-pages.zip");
  assert.deepEqual(zip.files, ["report-page-1.jpg", "report-page-2.jpg"]);
  assert.match(outcome.detail, /ZIP download prepared with 2 page images/);
  assert.deepEqual(revoked, ["blob:page-1", "blob:page-2"]);
  assert.equal(runtimeFingerprint(runtime), before);
});

test("JPG zip failure, engine failure, cancel and stale download nothing", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);

  const zipSpy = downloadSpy();
  const zipFailed = await exportSecondaryImages(
    { ...baseInput(runtime, zipSpy), pageCount: 2 },
    { loadEngine: imagesEngine(2), loadZip: fakeZip(true).loadZip, revokeObjectUrl: () => {} },
  );
  assert.equal(zipFailed.status, "failed");
  assert.equal(zipSpy.downloads.length, 0);

  const engineSpy = downloadSpy();
  const engineFailed = await exportSecondaryImages(
    { ...baseInput(runtime, engineSpy), pageCount: 2 },
    {
      loadEngine: async () =>
        cast<ImagesEngineModule>({
          renderPdfPagesToImages: async () => {
            throw new Error("Page 2 took too long to render.");
          },
        }),
      loadZip: fakeZip().loadZip,
    },
  );
  assert.equal(engineFailed.status, "failed");
  assert.match(engineFailed.detail, /took too long to render/);
  assert.equal(engineSpy.downloads.length, 0);

  const cancelSpy = downloadSpy();
  const controller = new AbortController();
  controller.abort();
  const cancelled = await exportSecondaryImages(
    { ...baseInput(runtime, cancelSpy, { signal: controller.signal }), pageCount: 2 },
    { loadEngine: imagesEngine(2), loadZip: fakeZip().loadZip },
  );
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelSpy.downloads.length, 0);

  const staleSpy = downloadSpy();
  const revoked: string[] = [];
  const stale = await exportSecondaryImages(
    {
      ...baseInput(runtime, staleSpy, {
        getCurrentSnapshot: () => null,
      }),
      pageCount: 2,
    },
    {
      loadEngine: imagesEngine(2),
      loadZip: fakeZip().loadZip,
      revokeObjectUrl: (url) => revoked.push(url),
    },
  );
  assert.equal(stale.status, "stale");
  assert.equal(staleSpy.downloads.length, 0);
  assert.deepEqual(revoked, ["blob:page-1", "blob:page-2"]);

  assert.equal(runtimeFingerprint(runtime), before);
});

// --- Word ---

function wordEngine(behavior: "ok" | "fail" | "cancel") {
  const seen: { fileName?: string } = {};
  return {
    seen,
    loadWord: async () => ({
      convert: async (
        file: File,
        options: { onProgress?: (message: string) => void },
        signal: AbortSignal,
      ) => {
        seen.fileName = file.name;
        options.onProgress?.("Converting pages");
        if (behavior === "fail") throw new Error("engine said no");
        if (behavior === "cancel") {
          const error = new Error("Conversion cancelled.");
          error.name = "AbortError";
          throw error;
        }
        assert.equal(signal.aborted, false);
        return { blob: new Blob(["docx-bytes"]) };
      },
      normalizeError: (error: unknown) => ({
        code:
          error instanceof Error && error.name === "AbortError"
            ? "cancelled"
            : "conversion-failed",
        message:
          error instanceof Error
            ? error.message
            : "The document could not be converted.",
      }),
    }),
  };
}

test("Word export forces the Finish stem .docx and passes a stem-named File", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);
  const spy = downloadSpy();
  const word = wordEngine("ok");
  const progress: string[] = [];
  const outcome = await exportSecondaryWord(
    { ...baseInput(runtime, spy), onProgress: (m: string) => progress.push(m) },
    { loadWord: word.loadWord },
  );
  assert.equal(outcome.status, "downloaded");
  assert.equal(spy.downloads[0].fileName, "report.docx");
  assert.equal(word.seen.fileName, "report.pdf");
  assert.deepEqual(progress, ["Converting pages"]);
  assert.equal(runtimeFingerprint(runtime), before);
});

test("Word failure surfaces engine copy; cancel and stale download nothing", async () => {
  const runtime = fakeRuntime();
  const before = runtimeFingerprint(runtime);

  const failSpy = downloadSpy();
  const failed = await exportSecondaryWord(baseInput(runtime, failSpy), {
    loadWord: wordEngine("fail").loadWord,
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed.detail, "engine said no");
  assert.equal(failSpy.downloads.length, 0);

  const cancelSpy = downloadSpy();
  const cancelled = await exportSecondaryWord(baseInput(runtime, cancelSpy), {
    loadWord: wordEngine("cancel").loadWord,
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelSpy.downloads.length, 0);

  const staleSpy = downloadSpy();
  const stale = await exportSecondaryWord(
    baseInput(runtime, staleSpy, {
      getCurrentSnapshot: () => ({ documentId: "doc-9", revisionNumber: 3 }),
    }),
    { loadWord: wordEngine("ok").loadWord },
  );
  assert.equal(stale.status, "stale");
  assert.equal(staleSpy.downloads.length, 0);

  assert.equal(runtimeFingerprint(runtime), before);
});

// --- Isolation + lazy-loading pins ---

test("side-exports never touch revision/history/analytics/recent code", () => {
  const wrapper = read("lib/pdf/workspace/secondaryExports.ts");
  const component = read(
    "components/pdf/workspace/WorkspaceSecondaryExports.tsx",
  );
  for (const source of [wrapper, component]) {
    for (const forbidden of [
      "recordRecentFile",
      "useAnalytics",
      "beginWorkspaceExport",
      "completeWorkspaceExport",
      "failWorkspaceExport",
      "replaceSession",
      "publishRevision",
      "recordWorkspaceOperation",
      "localStorage",
      "sessionStorage",
    ]) {
      assert.equal(
        source.includes(forbidden),
        false,
        `secondary exports must not reference ${forbidden}`,
      );
    }
  }
});

test("engines load lazily on click, never in the Finish initial bundle", () => {
  const wrapper = read("lib/pdf/workspace/secondaryExports.ts");
  // Dynamic imports inside the export calls only.
  assert.match(wrapper, /await import\("\.\.\/extractTextEngine\.ts"\)/);
  assert.match(wrapper, /await import\("\.\.\/pdfToImagesEngine\.ts"\)/);
  assert.match(wrapper, /await import\("jszip"\)/);
  assert.match(wrapper, /import\("\.\.\/\.\.\/conversion\/browser\/BrowserPdfToWordEngine\.ts"\)/);
  assert.match(wrapper, /import\("\.\.\/\.\.\/conversion\/ConversionCoordinator\.ts"\)/);
  // No static engine imports in the wrapper or the Finish component.
  const staticImport = /^import[^;]*(extractTextEngine|pdfToImagesEngine|jszip|BrowserPdfToWordEngine|ConversionCoordinator)/m;
  assert.equal(staticImport.test(wrapper), false);
  const component = read(
    "components/pdf/workspace/WorkspaceSecondaryExports.tsx",
  );
  assert.equal(staticImport.test(component), false);
  const finish = read("components/pdf/workspace/WorkspaceFinish.tsx");
  assert.match(finish, /<WorkspaceSecondaryExports name=\{name\} \/>/);
  assert.equal(staticImport.test(finish), false);
});
