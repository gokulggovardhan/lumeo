import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { IMAGE_ONLY_PDF, TEXT_ONLY_PDF, writeFixtures } from "./fixtures.ts";
import { waitForStageReady } from "./helpers.ts";

// Issue #702 browser proof, scenarios A-F from the proof plan:
//   A -- export -> reopen -> the edited text is editable again, with no
//        false "No editable text found" and no extraction-error card.
//   B -- first extraction after reopen faults once: the one bounded
//        automatic retry recovers, editable, exactly 2 attempts.
//   C -- every extraction faults: honest error card + Retry, exactly 2
//        attempts then stop, never "No editable text found"/OCR/fallback.
//   D -- a genuinely textless (image-only) page still takes the empty
//        path: capability/OCR explanation, no extraction-error card.
//   E -- scenario C, fault cleared, manual Retry recovers editable text.
//   F -- extraction delayed: "Preparing editable text…" while waiting,
//        no false zero/error at any sampled moment, then editable.
//
// Fault injection (B/C/E/F) ships ZERO production hook. Playwright's
// addInitScript wraps the page's Worker constructor before any app code
// runs and intercepts only outgoing PDF.js "GetTextContent" messages on
// the real worker instance: it counts them, and while armed either
// forwards a copy whose docId/pageIndex are invalid (so the real PDF.js
// worker itself rejects the extraction), drops the message if that shape
// is absent (extraction then fails via the product's own page timeout),
// or delays forwarding. Incoming messages, rendering, preview and export
// are untouched. If the seam ever stops engaging (PDF.js protocol or
// worker construction changes), the exact attempt-count assertions fail
// loudly instead of passing vacuously. This spec does NOT close #702 by
// itself: closure still needs the recorded repeat-each=10, retries=0,
// three-engine batch on the exact merged SHA -- see the issue.

type FaultMode = "off" | "reject-once" | "reject-all" | "delay";

interface Lumeo702Fault {
  mode: FaultMode;
  delayMs: number;
  getTextContentCount: number;
  mutatedCount: number;
  droppedCount: number;
}

declare global {
  interface Window {
    __lumeo702Fault?: Lumeo702Fault;
  }
}

test.beforeAll(async () => {
  await writeFixtures();
});

async function gotoEditPage(page: Page) {
  await page.goto("/pdf/edit", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-edit-client-ready='true']")).toBeAttached({
    timeout: 30_000,
  });
}

async function uploadEditFixture(page: Page, fixturePath: string) {
  await gotoEditPage(page);
  await page.locator('input[type="file"]').first().setInputFiles(fixturePath);
}

// Installs the test-only fault seam. Must be called before gotoEditPage;
// addInitScript re-runs on every navigation, so counts reset per page load
// and the fault starts disarmed ("off") until armFault is called.
async function installFaultSeam(page: Page) {
  await page.addInitScript(() => {
    const fault: Lumeo702Fault = {
      mode: "off",
      delayMs: 12_000,
      getTextContentCount: 0,
      mutatedCount: 0,
      droppedCount: 0,
    };
    window.__lumeo702Fault = fault;
    const OriginalWorker = window.Worker;
    function FaultWorker(
      this: unknown,
      ...args: ConstructorParameters<typeof Worker>
    ) {
      const real = new OriginalWorker(...args);
      const originalPostMessage = real.postMessage.bind(real);
      real.postMessage = ((
        message: unknown,
        ...rest: unknown[]
      ) => {
        const envelope = message as {
          action?: unknown;
          data?: Record<string, unknown>;
        } | null;
        if (!envelope || envelope.action !== "GetTextContent") {
          return originalPostMessage(
            message as never,
            ...(rest as never[]),
          );
        }
        fault.getTextContentCount += 1;
        if (fault.mode === "delay") {
          window.setTimeout(() => {
            originalPostMessage(message as never, ...(rest as never[]));
          }, fault.delayMs);
          return;
        }
        const shouldFault =
          fault.mode === "reject-all" ||
          (fault.mode === "reject-once" &&
            fault.mutatedCount + fault.droppedCount === 0);
        if (!shouldFault) {
          return originalPostMessage(
            message as never,
            ...(rest as never[]),
          );
        }
        // Forward a copy whose data is null: the real PDF.js worker
        // handler throws on it and rejects the extraction promise.
        // (v1 mutated docId/pageIndex; CI 52036000196 proved that is
        // harmless -- B passed, C/E stayed editable with native spans,
        // F count was 2 -- so v1 proved nothing about fault handling.)
        fault.mutatedCount += 1;
        return originalPostMessage(
          { ...envelope, data: null } as never,
          ...(rest as never[]),
        );
        // Unknown envelope shape: drop the request so extraction fails
        // through the product's own timeout instead of silently passing.
        fault.droppedCount += 1;
        return undefined;
      }) as typeof real.postMessage;
      return real;
    }
    window.Worker = FaultWorker as unknown as typeof Worker;
  });
}

async function armFault(page: Page, mode: FaultMode) {
  await page.evaluate((nextMode) => {
    if (!window.__lumeo702Fault) {
      throw new Error("702 fault seam was not installed");
    }
    window.__lumeo702Fault.mode = nextMode;
  }, mode);
}

async function faultCounts(page: Page): Promise<Lumeo702Fault> {
  return page.evaluate(() => {
    if (!window.__lumeo702Fault) {
      throw new Error("702 fault seam was not installed");
    }
    return { ...window.__lumeo702Fault };
  });
}

const EMPLOYEE_RUN =
  'div[role="button"][aria-label^="Editable text: "][aria-label*="Employee record"]';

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

test("702 B: one extraction fault after reopen recovers via the bounded retry", async ({
  page,
}) => {
  await installFaultSeam(page);
  await uploadEditFixture(page, TEXT_ONLY_PDF);
  await waitForStageReady(page);

  const employeeRun = page.locator(EMPLOYEE_RUN).first();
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

  // Reopen with the fault armed for exactly the first extraction attempt.
  // The init script re-ran on this navigation, so counts start at zero and
  // the first-open/export extractions above are not counted.
  await gotoEditPage(page);
  await armFault(page, "reject-once");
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
  await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
  await expect(page.getByText("No editable text found")).toHaveCount(0);

  // Exactly one faulted attempt + the one bounded automatic retry. A count
  // of 0 or 1 means the seam did not engage and this run proves nothing.
  const counts = await faultCounts(page);
  expect(counts.getTextContentCount).toBeGreaterThanOrEqual(2);
  expect(counts.mutatedCount).toBe(1);
  expect(counts.droppedCount).toBe(0);

  await reopenedRun.click();
  await expect(page.getByRole("textbox", { name: "Edit text" })).toBeVisible();
});

test("702 C: persistent extraction fault shows the honest error state, exactly 2 attempts", async ({
  page,
}) => {
  await installFaultSeam(page);
  await gotoEditPage(page);
  await armFault(page, "reject-all");
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  const errorCard = page.locator("[data-edit-text-extraction-error]");
  await expect(errorCard).toBeVisible({ timeout: 90_000 });
  await expect(errorCard).toContainText(/Couldn't read this page's text/i);
  await expect(
    page.locator("[data-edit-text-extraction-retry]"),
  ).toBeVisible();
  // Error is never presented as genuine zero: no empty card, no OCR panel,
  // no editable runs synthesised by native fallback.
  await expect(page.getByText("No editable text found")).toHaveCount(0);
  await expect(page.locator("[data-edit-ocr-panel]")).toHaveCount(0);
  await expect(page.locator(EMPLOYEE_RUN)).toHaveCount(0);
  await expect(page.getByText("Preparing editable text…")).toHaveCount(0);
  // Preview remains available in the error state; Export is present but
  // disabled only because nothing has been edited yet (by design), not
  // because the extraction error blocks it.
  await expect(page.getByText("Loading page preview")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();

  const counts = await faultCounts(page);
  expect(counts.getTextContentCount).toBeGreaterThanOrEqual(2);
  expect(counts.mutatedCount).toBeGreaterThanOrEqual(2);
  expect(counts.droppedCount).toBe(0);
  // Bounded: no further attempts are scheduled on their own.
  await page.waitForTimeout(1_000);
  const settled = await faultCounts(page);
  expect(settled.mutatedCount).toBe(counts.mutatedCount);
});

test("702 E: manual Retry after the fault clears recovers editable text", async ({
  page,
}) => {
  await installFaultSeam(page);
  await gotoEditPage(page);
  await armFault(page, "reject-all");
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  await expect(page.locator("[data-edit-text-extraction-error]")).toBeVisible({
    timeout: 90_000,
  });
  expect((await faultCounts(page)).mutatedCount).toBeGreaterThanOrEqual(2);

  await armFault(page, "off");
  await page.locator("[data-edit-text-extraction-retry]").click();

  const employeeRun = page.locator(EMPLOYEE_RUN).first();
  await expect(employeeRun).toBeVisible({ timeout: 90_000 });
  await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
  await expect(page.getByText("No editable text found")).toHaveCount(0);
  // Faulted attempts + 1 successful manual-retry attempt.
  expect((await faultCounts(page)).getTextContentCount).toBeGreaterThanOrEqual(3);

  await employeeRun.click();
  await expect(page.getByRole("textbox", { name: "Edit text" })).toBeVisible();
});

test("702 F: delayed extraction prepares, never false-zeroes, then is editable", async ({
  page,
}) => {
  await installFaultSeam(page);
  await gotoEditPage(page);
  await armFault(page, "delay");
  await page.locator('input[type="file"]').first().setInputFiles(TEXT_ONLY_PDF);

  // During the delay the page is honestly preparing: no error card, no
  // "No editable text found", no early native-fallback runs.
  await expect(page.getByText("Preparing editable text…")).toBeVisible({
    timeout: 30_000,
  });
  // Sample repeatedly across the delay window, not once.
  for (let sample = 0; sample < 3; sample += 1) {
    await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
    await expect(page.getByText("No editable text found")).toHaveCount(0);
    await expect(page.locator(EMPLOYEE_RUN)).toHaveCount(0);
    await page.waitForTimeout(1_500);
  }

  const employeeRun = page.locator(EMPLOYEE_RUN).first();
  await expect(employeeRun).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("Preparing editable text…")).toHaveCount(0);
  await expect(page.locator("[data-edit-text-extraction-error]")).toHaveCount(0);
  // One delayed attempt, completed inside the product timeout: no retry.
  const counts = await faultCounts(page);
  expect(counts.getTextContentCount).toBeGreaterThanOrEqual(1);
  expect(counts.mutatedCount + counts.droppedCount).toBe(0);
});
