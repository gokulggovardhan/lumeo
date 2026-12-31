import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { TEXT_ONLY_PDF, writeFixtures } from "./fixtures.ts";
import { installOwnedAnalyticsMarker } from "./owned-analytics-marker";
import { waitForStageReady } from "./helpers.ts";


test.beforeEach(async ({ context }) => {
  await installOwnedAnalyticsMarker(context);
});
const EDITABLE_RUN = 'div[role="button"][aria-label^="Editable text"]';

function jpegDimensions(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Not a JPEG");
  }

  const sof = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
    0xcf,
  ]);
  let offset = 2;

  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= bytes.length) break;

    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (sof.has(marker)) {
      return {
        height: bytes.readUInt16BE(offset + 3),
        width: bytes.readUInt16BE(offset + 5),
      };
    }
    offset += length;
  }

  throw new Error("JPEG dimensions not found");
}

function collectProductionAssetFailures(page: import("@playwright/test").Page) {
  const failures: string[] = [];
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (
      url.hostname === "lumeo.in" &&
      /\.(?:js|mjs|wasm)(?:\?|$)/i.test(url.pathname)
    ) {
      failures.push(`${url.pathname}: ${request.failure()?.errorText ?? "failed"}`);
    }
  });
  return failures;
}

test.beforeAll(async () => {
  await writeFixtures();
});

// Error 1102 evidence (run 52879187108, 2026-12-31): the document
// itself returned HTTP 503 "Worker exceeded resource limits" for
// /pdf/edit, /heic-to-jpeg and /pdf/crop, and the tiny
// /api/public/announcements + /api/analytics/setting calls 503'd in
// the same window, while the same routes returned 200 minutes
// later. Asserting the document status here names that failure
// immediately instead of masking it as a 30 s "upload control not
// found" locator timeout. No timeout is weakened.
async function gotoDocumentOk(
  page: import("@playwright/test").Page,
  pathname: string,
) {
  const response = await page.goto(pathname, {
    waitUntil: "domcontentloaded",
  });
  expect(
    response?.status(),
    `${pathname} document must return HTTP 200; a 503 here is ` +
      "Cloudflare Error 1102 (Worker exceeded resource limits), " +
      "not a missing workspace control",
  ).toBe(200);
}

async function openEditPdfReady(page: import("@playwright/test").Page) {
  await gotoDocumentOk(page, "/pdf/edit");
  await expect(page.locator("[data-edit-client-ready='true']")).toBeAttached({
    timeout: 30_000,
  });
}

async function openUploadWorkspaceReady(
  page: import("@playwright/test").Page,
  pathname: string,
) {
  await gotoDocumentOk(page, pathname);
  await expect(page.locator('input[type="file"]').first()).toHaveAttribute(
    "data-upload-client-ready",
    "true",
    { timeout: 30_000 },
  );
}

async function selectRefreshedNativeRun(
  page: import("@playwright/test").Page,
  run: import("@playwright/test").Locator,
  workspace: import("@playwright/test").Locator,
  expectedOperationCount: string,
) {
  const inlinePanel = page.locator("[data-edit-inline-panel]");

  // A native save replaces the live PDF byte snapshot and intentionally
  // rebuilds PDF.js detection + source-operator matching. In WebKit the
  // first click can occasionally land on the just-refreshed overlay while
  // that DOM node is being replaced, so the browser reports a completed
  // click but the selection event never reaches the new node. Recover only
  // the non-mutating selection once; never repeat Apply/edit/export work.
  await waitForStageReady(page);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await expect(run).toBeVisible({ timeout: 90_000 });
    await run.click();

    try {
      await expect(inlinePanel).toBeAttached({ timeout: 10_000 });
      await expect(run).toHaveAttribute("aria-pressed", "true");
      return;
    } catch (selectionError) {
      if (attempt === 1) throw selectionError;

      // Prove the already-committed native mutation is still exactly one
      // semantic operation before attempting the selection-only recovery.
      await expect(workspace).toHaveAttribute(
        "data-edit-operation-count",
        expectedOperationCount,
      );
      await waitForStageReady(page);
    }
  }
}

// Phase-1 CSP is report-only with deliberately no report collector, so
// browsers log this exact nag on every page. It is not an app error and
// not a violation; real report-only violations still fail below.
function isReportOnlyCspNag(text: string): boolean {
  return (
    text.startsWith("The Content Security Policy '") &&
    text.includes(
      "was delivered in report-only mode, but does not specify a 'report-to'",
    )
  );
}

test("production Edit PDF loads the deployed pdf.js worker and detects text", async ({
  page,
}) => {
  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await openEditPdfReady(page);
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  const editableRuns = page.locator(EDITABLE_RUN);
  await expect(editableRuns.first()).toBeVisible();

  const labels = await editableRuns.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("aria-label") ?? "").join(" "),
  );
  expect(labels).toContain("Employee record");
  expect(labels).toContain("123-45-6789");

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("production Edit PDF applies native formatting and exports a valid PDF", async ({
  page,
}) => {
  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isReportOnlyCspNag(message.text()))
      consoleErrors.push(message.text());
  });

  await openEditPdfReady(page);
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  const employeeRun = page
    .locator('div[role="button"][aria-label^="Editable text: "][aria-label*="Employee record"]')
    .first();
  await expect(employeeRun).toBeVisible({ timeout: 90_000 });
  await employeeRun.click();

  const workspace = page.locator("[data-edit-operation-count]");
  await expect(workspace).toHaveAttribute("data-edit-operation-count", "0");
  await page.getByRole("button", { name: "Format" }).click();
  const scale = page.getByRole("spinbutton", { name: "Native horizontal scale" });
  await expect(scale).toHaveValue("100");
  await scale.fill("95");

  await page.getByRole("button", { name: "Apply edit" }).click();
  await expect(workspace).toHaveAttribute("data-edit-operation-count", "1");

  const refreshedRun = page
    .locator('div[role="button"][aria-label^="Editable text: "][aria-label*="Employee record"]')
    .first();
  await selectRefreshedNativeRun(page, refreshedRun, workspace, "1");

  const refreshedFormatButton = page.getByRole("button", { name: "Format" });
  await expect(refreshedFormatButton).toBeVisible();
  await refreshedFormatButton.click();
  await expect(page.getByRole("spinbutton", { name: "Native horizontal scale" })).toHaveValue("95");
  await expect(workspace).toHaveAttribute("data-edit-operation-count", "1");

  await page.getByRole("button", { name: "Export PDF" }).click();
  const downloadButton = page.getByRole("button", { name: "Download edited PDF" });
  await expect(downloadButton).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await downloadButton.click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();

  const bytes = await readFile(outputPath!);
  expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  const exported = await PDFDocument.load(bytes);
  expect(exported.getPageCount()).toBe(1);

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("production HEIC/HEIF worker preserves full-resolution output and download", async ({
  page,
}, testInfo) => {
  const fixturePath = process.env.HEIC_RESOLUTION_FIXTURE;
  test.skip(!fixturePath, "HEIC production fixture was not generated.");

  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const source = await readFile(fixturePath!);
  const useHeifName = testInfo.project.name.includes("webkit");
  const name = useHeifName ? "CLOUDFLARE-PROD.HEIF" : "CLOUDFLARE-PROD.HEIC";
  const mimeType = useHeifName ? "image/heif" : "image/heic";

  await openUploadWorkspaceReady(page, "/heic-to-jpeg");
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType,
    buffer: source,
  });
  await expect(page.getByRole("heading", { name: "1 photo detected" })).toBeVisible();

  await page.getByLabel("Quality").selectOption("92");
  await page.getByRole("button", { name: "Convert to JPEG" }).click();

  const asset = page.locator('[data-photo-asset][data-status="done"]').first();
  await expect(asset).toHaveAttribute("data-primary-dimensions", "6048x8064");
  await expect(asset).toHaveAttribute("data-decoded-dimensions", "6048x8064");
  await expect(asset).toHaveAttribute("data-output-dimensions", "6048x8064");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JPEG", exact: true }).first().click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();

  const output = await readFile(outputPath!);
  expect([...output.subarray(0, 3)]).toEqual([255, 216, 255]);
  expect(jpegDimensions(output)).toEqual({ width: 6048, height: 8064 });

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});


test("production HEIC batch isolates corrupt input, recovers, and ZIP preserves full resolution", async ({
  page,
}, testInfo) => {
  test.skip(
    !testInfo.project.name.includes("chromium"),
    "full-resolution corruption/ZIP production smoke runs once in Chromium",
  );

  const fixturePath = process.env.HEIC_RESOLUTION_FIXTURE;
  test.skip(!fixturePath, "HEIC production fixture was not generated.");

  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const heic = await readFile(fixturePath!);
  await openUploadWorkspaceReady(page, "/heic-to-jpeg");
  await page.locator('input[type="file"]').setInputFiles([
    { name: "VALID-BEFORE.HEIC", mimeType: "image/heic", buffer: heic },
    { name: "BROKEN.HEIC", mimeType: "image/heic", buffer: Buffer.from("corrupt input") },
    { name: "VALID-AFTER.HEIC", mimeType: "image/heic", buffer: heic },
  ]);

  await page.getByLabel("Quality").selectOption("92");
  await page.getByRole("button", { name: "Convert to JPEG" }).click();
  await expect(page.getByText("2 converted, 1 failed.", { exact: false })).toBeVisible({
    timeout: 120_000,
  });

  const successful = page.locator('[data-photo-asset][data-status="done"]');
  const failed = page.locator('[data-photo-asset][data-status="failed"]');
  await expect(successful).toHaveCount(2);
  await expect(failed).toHaveCount(1);

  for (let index = 0; index < 2; index += 1) {
    await expect(successful.nth(index)).toHaveAttribute(
      "data-primary-dimensions",
      "6048x8064",
    );
    await expect(successful.nth(index)).toHaveAttribute(
      "data-decoded-dimensions",
      "6048x8064",
    );
    await expect(successful.nth(index)).toHaveAttribute(
      "data-output-dimensions",
      "6048x8064",
    );
  }

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all (2)" }).click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();

  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await readFile(outputPath!));
  expect(Object.keys(zip.files).sort()).toEqual([
    "VALID-AFTER.jpg",
    "VALID-BEFORE.jpg",
  ]);

  for (const name of ["VALID-BEFORE.jpg", "VALID-AFTER.jpg"]) {
    const bytes = await zip.file(name)!.async("nodebuffer");
    expect(jpegDimensions(bytes)).toEqual({ width: 6048, height: 8064 });
  }

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("production HEIC workspace remains usable on a narrow mobile viewport", async ({
  page,
}, testInfo) => {
  test.skip(
    !testInfo.project.name.includes("chromium"),
    "mobile production layout smoke runs once in Chromium",
  );

  await page.setViewportSize({ width: 375, height: 812 });
  await openUploadWorkspaceReady(page, "/heic-to-jpeg");

  await expect(page.getByText("Choose photos", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Your photos are processed in your browser.", { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByText("Choose photos", { exact: true }).click();
  const chooser = await chooserPromise;
  expect(chooser.isMultiple()).toBe(true);
});


async function expectDownloadedPdf(
  page: import("@playwright/test").Page,
  action: () => Promise<void>,
  expectedPages: number,
) {
  const downloadPromise = page.waitForEvent("download");
  await action();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();

  const bytes = await readFile(outputPath!);
  expect(bytes.length).toBeGreaterThan(500);
  expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  const document = await PDFDocument.load(bytes);
  expect(document.getPageCount()).toBe(expectedPages);
}

test("production Merge PDF processes and downloads a real two-page result", async ({
  page,
}, testInfo) => {
  test.skip(
    !testInfo.project.name.includes("chromium"),
    "representative PDF-tool output smoke runs once in Chromium",
  );

  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const fixture = await readFile(TEXT_ONLY_PDF);
  await openUploadWorkspaceReady(page, "/pdf/merge");
  await page.locator('input[type="file"]').first().setInputFiles([
    { name: "merge-a.pdf", mimeType: "application/pdf", buffer: fixture },
    { name: "merge-b.pdf", mimeType: "application/pdf", buffer: fixture },
  ]);

  const merge = page.getByRole("button", { name: "Merge PDFs" });
  await expect(merge).toBeEnabled({ timeout: 60_000 });
  await merge.click();

  const download = page.getByRole("button", { name: "Download merged PDF" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  await expectDownloadedPdf(page, () => download.click(), 2);

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("production Crop PDF exports a valid PDF", async ({ page }, testInfo) => {
  test.skip(
    !testInfo.project.name.includes("chromium"),
    "representative PDF-tool output smoke runs once in Chromium",
  );

  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await openUploadWorkspaceReady(page, "/pdf/crop");
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  const apply = page.getByRole("button", { name: "Apply Crop" });
  await expect(apply).toBeEnabled({ timeout: 60_000 });
  await apply.click();

  const download = page.getByRole("button", { name: "Download cropped PDF" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  await expectDownloadedPdf(page, () => download.click(), 1);

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("production Watermark PDF exports a valid text-watermarked PDF", async ({
  page,
}, testInfo) => {
  test.skip(
    !testInfo.project.name.includes("chromium"),
    "representative PDF-tool output smoke runs once in Chromium",
  );

  const assetFailures = collectProductionAssetFailures(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await openUploadWorkspaceReady(page, "/pdf/watermark");
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  const watermarkText = page.getByLabel("Text", { exact: true });
  await expect(watermarkText).toBeVisible({ timeout: 60_000 });
  await watermarkText.fill("CLOUDFLARE");

  const apply = page.getByRole("button", { name: "Add Watermark" });
  await expect(apply).toBeEnabled();
  await apply.click();

  const download = page.getByRole("button", { name: "Download watermarked PDF" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  await expectDownloadedPdf(page, () => download.click(), 1);

  expect(assetFailures).toEqual([]);
  expect(pageErrors).toEqual([]);
});
