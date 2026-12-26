import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { IMAGE_ONLY_PDF, TEXT_ONLY_PDF, writeFixtures } from "./fixtures.ts";
import { waitForStageReady } from "./helpers.ts";

// Issue #702 browser proof, scenarios A and D from the proof plan:
//   A -- export -> reopen -> the edited text is editable again, with no
//        false "No editable text found" and no extraction-error card.
//   D -- a genuinely textless (image-only) page still takes the empty
//        path: capability/OCR explanation, no extraction-error card.
// Fault-injection scenarios B/C/E/F need a PDF.js-boundary seam that does
// not exist without shipping a test hook; their attempt-count behaviour is
// proven in tests/edit-text-extraction-outcome.test.ts instead. This spec
// therefore does NOT close #702 by itself -- see the issue for the counts.

test.beforeAll(async () => {
  await writeFixtures();
});

async function uploadEditFixture(page: Page, fixturePath: string) {
  await page.goto("/pdf/edit", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-edit-client-ready='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page.locator('input[type="file"]').first().setInputFiles(fixturePath);
}

test("702 A: exported PDF reopens with its edited text editable", async ({
  page,
}) => {
  await uploadEditFixture(page, TEXT_ONLY_PDF);
  await waitForStageReady(page);

  const employeeRun = page
    .locator(
      'div[role="button"][aria-label^="Editable text: "][aria-label*="Employee record"]',
    )
    .first();
  await expect(employeeRun).toBeVisible({ timeout: 90_000 });
  await employeeRun.click();

  const editor = page.getByRole("textbox", { name: "Edit text" });
  await expect(editor).toBeVisible();
  await editor.fill("Employee file");
  await page.getByRole("button", { name: "Apply edit" }).click();
  await waitForStageReady(page);
  await expect(
    page.locator(
      'div[role="button"][aria-label^="Editable text: "][aria-label*="Employee file"]',
    ),
  ).toBeVisible({ timeout: 90_000 });

  await page.getByRole("button", { name: "Export PDF" }).click();
  const downloadButton = page.getByRole("button", {
    name: "Download edited PDF",
  });
  await expect(downloadButton).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await downloadButton.click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();
  const exportedBytes = await readFile(outputPath!);
  expect(exportedBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

  // Reopen the exported bytes -- the exact transition where #702 presented
  // as permanently read-only / "No editable text found".
  await page.goto("/pdf/edit", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-edit-client-ready='true']")).toBeAttached({
    timeout: 30_000,
  });
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "reopened-edited.pdf",
      mimeType: "application/pdf",
      buffer: exportedBytes,
    });

  const reopenedRun = page
    .locator(
      'div[role="button"][aria-label^="Editable text: "][aria-label*="Employee file"]',
    )
    .first();
  await expect(reopenedRun).toBeVisible({ timeout: 90_000 });
  await waitForStageReady(page);
  await expect(page.getByText("Preparing editable text…")).toHaveCount(0);
  await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
  await expect(page.getByText("No editable text found")).toHaveCount(0);

  // Editable, not merely highlighted: the edit affordance opens.
  await reopenedRun.click();
  await expect(page.getByRole("textbox", { name: "Edit text" })).toBeVisible();
});

test("702 D: genuinely textless page keeps the empty path, no error card", async ({
  page,
}) => {
  await uploadEditFixture(page, IMAGE_ONLY_PDF);

  await expect(page.getByText("Loading page preview")).toHaveCount(0, {
    timeout: 90_000,
  });
  const pageCapability = page.locator("[data-edit-page-capability]");
  await expect(pageCapability).toHaveAttribute(
    "data-edit-page-capability",
    "no-detected-text",
    { timeout: 90_000 },
  );
  await expect(
    page.locator("[data-edit-page-capability-explanation]"),
  ).toContainText(/image content without a proven native text layer/i, {
    timeout: 30_000,
  });
  await expect(page.locator("[data-edit-ocr-panel]")).toBeVisible({
    timeout: 30_000,
  });
  // Genuine empty is not an extraction failure.
  await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
  await expect(page.getByText("Preparing editable text…")).toHaveCount(0);
});
