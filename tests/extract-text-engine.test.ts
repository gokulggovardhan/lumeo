import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  extractPdfText,
  isEncryptedPdfError,
  PAGE_EXTRACT_TIMEOUT_MS,
  UNREADABLE_PAGE_TEXT,
} from "../lib/pdf/extractTextEngine.ts";

const read = (path: string) => readFileSync(path, "utf8");

type FakePage = {
  getTextContent: () => Promise<{ items: Array<{ str: string }> }>;
};

function fakeDocument(pages: Array<FakePage | Error>, tracker?: {
  destroyed: boolean;
  requested: number[];
}) {
  return {
    numPages: pages.length,
    getPage: async (pageNumber: number) => {
      tracker?.requested.push(pageNumber);
      const page = pages[pageNumber - 1];
      if (page instanceof Error) throw page;
      return page;
    },
    destroy: async () => {
      if (tracker) tracker.destroyed = true;
    },
  };
}

const textPage = (...items: string[]): FakePage => ({
  getTextContent: async () => ({ items: items.map((str) => ({ str })) }),
});

test("extracts every page in order with progress and destroys the document", async () => {
  const tracker = { destroyed: false, requested: [] as number[] };
  const progress: Array<[number, number]> = [];
  const result = await extractPdfText(
    new ArrayBuffer(8),
    { onProgress: (page, total) => progress.push([page, total]) },
    {
      openDocument: async () =>
        fakeDocument([textPage("Hello", "world"), textPage("Second")], tracker),
      yieldBetweenPages: async () => {},
    },
  );
  assert.deepEqual(result.pageTexts, ["Hello world", "Second"]);
  assert.deepEqual(result.unreadablePages, []);
  assert.equal(result.pageCount, 2);
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(tracker.requested, [1, 2]);
  assert.equal(tracker.destroyed, true);
});

test("a failing page is isolated with the exact standalone marker text", async () => {
  const broken: FakePage = {
    getTextContent: async () => {
      throw new Error("damaged content stream");
    },
  };
  const result = await extractPdfText(new ArrayBuffer(8), {}, {
    openDocument: async () =>
      fakeDocument([textPage("Before"), broken, textPage("After")]),
    yieldBetweenPages: async () => {},
  });
  assert.deepEqual(result.pageTexts, [
    "Before",
    "[This page could not be read -- it may use an unsupported encoding or a damaged content stream.]",
    "After",
  ]);
  assert.equal(result.pageTexts[1], UNREADABLE_PAGE_TEXT);
  assert.deepEqual(result.unreadablePages, [2]);
});

test("cancel between pages stops extraction and still destroys the document", async () => {
  const tracker = { destroyed: false, requested: [] as number[] };
  const controller = new AbortController();
  await assert.rejects(
    extractPdfText(
      new ArrayBuffer(8),
      {
        signal: controller.signal,
        onProgress: (page) => {
          if (page === 1) controller.abort();
        },
      },
      {
        openDocument: async () =>
          fakeDocument(
            [textPage("One"), textPage("Two"), textPage("Three")],
            tracker,
          ),
        yieldBetweenPages: async () => {},
      },
    ),
    (error: Error) => error.name === "AbortError",
  );
  assert.deepEqual(tracker.requested, [1]);
  assert.equal(tracker.destroyed, true);
});

test("an already-aborted signal never opens the document", async () => {
  const controller = new AbortController();
  controller.abort();
  let opened = false;
  await assert.rejects(
    extractPdfText(new ArrayBuffer(8), { signal: controller.signal }, {
      openDocument: async () => {
        opened = true;
        return fakeDocument([]);
      },
    }),
    (error: Error) => error.name === "AbortError",
  );
  assert.equal(opened, false);
});

test("open failures propagate for the consumer's error copy", async () => {
  await assert.rejects(
    extractPdfText(new ArrayBuffer(8), {}, {
      openDocument: async () => {
        throw new Error("No password given");
      },
    }),
    /password/,
  );
  assert.equal(isEncryptedPdfError(new Error("No password given")), true);
  assert.equal(isEncryptedPdfError(new Error("encrypted document")), true);
  assert.equal(isEncryptedPdfError(new Error("damaged xref")), false);
  assert.equal(isEncryptedPdfError("password"), false);
  assert.equal(PAGE_EXTRACT_TIMEOUT_MS, 15_000);
});

test("standalone Extract Text consumes the shared engine, no inline loop", () => {
  const tool = read("components/pdf/ExtractTextTool.tsx");
  assert.match(tool, /from "@\/lib\/pdf\/extractTextEngine"/);
  assert.match(tool, /await extractPdfText\(bytes\)/);
  // The loop, timeout and marker now live only in the engine.
  assert.equal(tool.includes("getTextContent"), false);
  assert.equal(tool.includes("UNREADABLE_PAGE_TEXT"), false);
  assert.equal(tool.includes("PAGE_EXTRACT_TIMEOUT_MS"), false);
  assert.equal(tool.includes("openPdfJsDocument"), false);
  // Standalone analytics/recent/copy behaviour is preserved in place.
  assert.match(tool, /toolSlug: "extract-text"/);
  assert.match(tool, /recordRecentFile\(\{ tool: "extract-text"/);
  assert.match(tool, /No selectable text found — this looks like a scanned document\./);
});
