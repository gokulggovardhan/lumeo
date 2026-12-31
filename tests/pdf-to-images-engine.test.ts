import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PDF_IMAGE_LARGE_FILE_WARNING_BYTES,
  PDF_IMAGE_VERY_LARGE_PAGE_COUNT,
  renderPdfPagesToImages,
  renderPdfPagesToImagesFromDocument,
  type RenderableDocument,
} from "../lib/pdf/pdfToImagesEngine.ts";

const read = (path: string) => readFileSync(path, "utf8");

type CanvasRecord = {
  canvas: FakeCanvas;
  blobCalls: Array<{ type?: string; quality?: number }>;
  fills: string[];
};

class FakeCanvas {
  width = 0;
  height = 0;
  blobType: string | null = null;
  blobNull = false;
  private record: CanvasRecord;
  constructor(record: CanvasRecord) {
    this.record = record;
  }
  getContext() {
    const record = this.record;
    return {
      fillStyle: "",
      fillRect() {
        record.fills.push(this.fillStyle);
      },
    };
  }
  toBlob(
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ) {
    this.record.blobCalls.push({ type, quality });
    if (this.blobNull) return callback(null);
    callback(
      new Blob(["image-bytes"], { type: this.blobType ?? type ?? "image/png" }),
    );
  }
}

function harness(options: {
  rotations?: Record<number, number>;
  failPages?: Set<number>;
  hangPages?: Set<number>;
  blobType?: string;
  blobNull?: boolean;
} = {}) {
  const canvases: CanvasRecord[] = [];
  const viewports: Array<{ page: number; scale: number; rotation: number }> = [];
  const revoked: string[] = [];
  const cancelledTasks: number[] = [];
  let urlCount = 0;

  const doc: RenderableDocument = {
    numPages: 100,
    getPage: async (pageNumber: number) => ({
      rotate: options.rotations?.[pageNumber] ?? 0,
      getViewport: ({ scale, rotation }) => {
        viewports.push({ page: pageNumber, scale, rotation });
        return { width: 612 * scale, height: 792 * scale };
      },
      render: () => {
        let rejectTask: (error: Error) => void = () => {};
        const promise = options.hangPages?.has(pageNumber)
          ? new Promise<void>((_resolve, reject) => {
              rejectTask = reject;
            })
          : options.failPages?.has(pageNumber)
            ? Promise.reject(new Error(`render failed ${pageNumber}`))
            : Promise.resolve();
        return {
          promise,
          cancel: () => {
            cancelledTasks.push(pageNumber);
            const error = new Error("cancelled");
            error.name = "RenderingCancelledException";
            rejectTask(error);
          },
        };
      },
    }),
  };

  const deps = {
    createCanvas: () => {
      const record: CanvasRecord = {
        canvas: null as unknown as FakeCanvas,
        blobCalls: [],
        fills: [],
      };
      const canvas = new FakeCanvas(record);
      canvas.blobType = options.blobType ?? null;
      canvas.blobNull = options.blobNull ?? false;
      record.canvas = canvas;
      canvases.push(record);
      return canvas as unknown as HTMLCanvasElement;
    },
    createObjectUrl: () => `blob:fake-${(urlCount += 1)}`,
    revokeObjectUrl: (url: string) => revoked.push(url),
    renderWithTimeout: async (
      task: { promise: Promise<void> },
    ) => {
      await task.promise;
    },
  };
  return { doc, deps, canvases, viewports, revoked, cancelledTasks };
}

const baseOptions = {
  totalPages: 100,
  dpi: 150,
  format: "jpeg" as const,
  quality: 0.85,
  stem: "report",
};

test("renders sequentially at dpi/72 with stored+user rotation, white fill, quality", async () => {
  const h = harness({ rotations: { 1: 90, 12: 0 } });
  const progress: string[] = [];
  const results = await renderPdfPagesToImagesFromDocument(
    h.doc,
    {
      ...baseOptions,
      pages: [1, 12],
      rotations: { 1: 90, 12: 270 },
      onPageStart: (index, total, page) =>
        progress.push(`start ${index}/${total} p${page}`),
      onPageComplete: (index, total, page) =>
        progress.push(`done ${index}/${total} p${page}`),
    },
    h.deps,
  );
  assert.deepEqual(
    results.map((item) => item.fileName),
    ["report-page-001.jpg", "report-page-012.jpg"],
  );
  assert.deepEqual(h.viewports, [
    { page: 1, scale: 150 / 72, rotation: 180 },
    { page: 12, scale: 150 / 72, rotation: 270 },
  ]);
  assert.deepEqual(progress, [
    "start 0/2 p1",
    "done 0/2 p1",
    "start 1/2 p12",
    "done 1/2 p12",
  ]);
  for (const record of h.canvases) {
    assert.deepEqual(record.fills, ["#FFFFFF"]);
    assert.deepEqual(record.blobCalls, [{ type: "image/jpeg", quality: 0.85 }]);
    // Canvas backing store released after every page.
    assert.equal(record.canvas.width, 0);
    assert.equal(record.canvas.height, 0);
  }
  assert.deepEqual(h.revoked, []);
});

test("single page keeps the standalone stem filename unless overridden", async () => {
  const h = harness();
  const standalone = await renderPdfPagesToImagesFromDocument(
    h.doc,
    { ...baseOptions, pages: [3] },
    h.deps,
  );
  assert.equal(standalone[0].fileName, "report.jpg");

  const finish = await renderPdfPagesToImagesFromDocument(
    h.doc,
    {
      ...baseOptions,
      pages: [1],
      singlePageFileName: "report-page-1.jpg",
    },
    h.deps,
  );
  assert.equal(finish[0].fileName, "report-page-1.jpg");
});

test("PNG omits quality; WebP-unsupported and empty blobs fail honestly", async () => {
  const png = harness();
  await renderPdfPagesToImagesFromDocument(
    png.doc,
    { ...baseOptions, pages: [1], format: "png" },
    png.deps,
  );
  assert.deepEqual(png.canvases[0].blobCalls, [
    { type: "image/png", quality: undefined },
  ]);

  const webp = harness({ blobType: "image/png" });
  await assert.rejects(
    renderPdfPagesToImagesFromDocument(
      webp.doc,
      { ...baseOptions, pages: [1, 2], format: "webp" },
      webp.deps,
    ),
    /WEBP export is not supported/,
  );
  assert.equal(webp.canvases[0].canvas.width, 0);

  const empty = harness({ blobNull: true });
  await assert.rejects(
    renderPdfPagesToImagesFromDocument(
      empty.doc,
      { ...baseOptions, pages: [7] },
      empty.deps,
    ),
    /Page 7 could not be exported/,
  );
});

test("a later page failure revokes every URL created for the batch", async () => {
  const h = harness({ failPages: new Set([2]) });
  await assert.rejects(
    renderPdfPagesToImagesFromDocument(
      h.doc,
      { ...baseOptions, pages: [1, 2, 3] },
      h.deps,
    ),
    /render failed 2/,
  );
  assert.deepEqual(h.revoked, ["blob:fake-1"]);
  assert.equal(h.canvases.length, 2);
});

test("cancel during a render cancels the task and revokes prior pages", async () => {
  const h = harness({ hangPages: new Set([2]) });
  const controller = new AbortController();
  const pending = renderPdfPagesToImagesFromDocument(
    h.doc,
    { ...baseOptions, pages: [1, 2], signal: controller.signal },
    h.deps,
  );
  // Let page 1 finish and page 2's render start, then cancel.
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort();
  await assert.rejects(pending, (error: Error) => error.name === "AbortError");
  assert.deepEqual(h.cancelledTasks, [2]);
  assert.deepEqual(h.revoked, ["blob:fake-1"]);
});

test("bytes wrapper renders all pages by default and destroys the document", async () => {
  const h = harness();
  let destroyed = false;
  const doc: RenderableDocument = {
    ...h.doc,
    numPages: 2,
    destroy: async () => {
      destroyed = true;
    },
  };
  const results = await renderPdfPagesToImages(
    new ArrayBuffer(8),
    { dpi: 150, format: "jpeg", quality: 0.85, stem: "doc" },
    { ...h.deps, openDocument: async () => doc },
  );
  assert.deepEqual(
    results.map((item) => item.fileName),
    ["doc-page-1.jpg", "doc-page-2.jpg"],
  );
  assert.equal(destroyed, true);
});

test("threshold constants mirror the standalone warnings", () => {
  assert.equal(PDF_IMAGE_VERY_LARGE_PAGE_COUNT, 150);
  assert.equal(PDF_IMAGE_LARGE_FILE_WARNING_BYTES, 40 * 1024 * 1024);
});

test("standalone PDF to JPG consumes the shared engine, UI/prefs preserved", () => {
  const tool = read("components/pdf/PdfToJpgTool.tsx");
  assert.match(tool, /renderPdfPagesToImagesFromDocument\(/);
  assert.match(tool, /from "@\/lib\/pdf\/pdfToImagesEngine"/);
  // Selection, prefs, ZIP download and analytics stay in the tool.
  assert.match(tool, /lumeo\.pdfToJpg\.dpiPreset/);
  assert.match(tool, /parsePageSelection/);
  assert.match(tool, /new JSZip\(\)/);
  assert.match(tool, /recordRecentFile\(/);
  assert.match(tool, /Rendering page \$\{index \+ 1\} of \$\{total\}\./);
  // The convert loop's filename rule now lives only in the engine.
  assert.equal(tool.includes("padStart(digits"), false);
});
