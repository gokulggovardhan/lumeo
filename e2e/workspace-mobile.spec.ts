import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { EDITABLE_TWO_PAGE_PDF, TWO_PAGE_PDF, writeFixtures } from "./fixtures.ts";

test.beforeAll(async () => {
  await writeFixtures();
});

async function clickWorkspaceNav(
  page: Page,
  label: "Edit" | "Pages" | "More" | "Finish",
) {
  // next dev injects a localhost-only Dev Tools portal that can sit above
  // fixed bottom navigation. Production builds do not render this portal.
  // Neutralize only that framework-owned test overlay so Playwright still
  // performs a normal pointer click on the real Lumeo navigation control.
  if (new URL(page.url()).hostname === "localhost") {
    await page.locator("nextjs-portal").evaluateAll((portals) => {
      for (const portal of portals) {
        (portal as HTMLElement).style.pointerEvents = "none";
      }
    });
  }

  await page
    .locator("[data-workspace-mobile-nav]")
    .getByRole("button", { name: label, exact: true })
    .click();
}

async function openConnectedWorkspace(page: Page) {
  await page.goto("/pdf/organize", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);

  const workspace = page.locator("[data-workspace-lifecycle]");
  await expect(workspace).toHaveAttribute("data-workspace-lifecycle", "ready", {
    timeout: 90_000,
  });

  await page.getByRole("button", { name: "Save organized PDF" }).click();
  await expect(page.getByText("Organized PDF ready")).toBeVisible({
    timeout: 90_000,
  });

  const nav = page.locator("[data-workspace-mobile-nav]");
  await expect(nav).toBeVisible();
  await clickWorkspaceNav(page, "Edit");
  await expect(page).toHaveURL(/\/pdf\/edit$/);
  await expect(page.locator("[data-workspace-mobile-nav]")).toBeVisible();
  await expectConnectedEditor(page);
}

async function expectConnectedEditor(page: Page) {
  await expect(
    page.locator('[data-workspace-projection-compatible="true"]'),
  ).toBeVisible({ timeout: 90_000 });
  // A route change and persistent navigation alone do not prove the editor
  // survived consuming the one-shot handoff. Wait for its real PDF preview.
  const preview = page.getByRole("img", { name: "Page 1 preview", exact: true });
  await expect(preview).toBeVisible({ timeout: 90_000 });
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) =>
    img.complete && img.naturalWidth > 0,
  )).toBe(true);
  await expect(page.getByRole("button", { name: "Select PDF", exact: true })).toHaveCount(0);
}

async function expectMobileNavFits(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const nav = page.locator("[data-workspace-mobile-nav]");
  await expect(nav).toBeVisible();

  const box = await nav.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    offset: document.documentElement.style.getPropertyValue(
      "--workspace-mobile-nav-offset",
    ),
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  expect(overflow.offset).toBe("4.5rem");

  for (const label of ["Edit", "Pages", "More", "Finish"]) {
    const button = nav.getByRole("button", { name: label, exact: true });
    await expect(button).toBeVisible();
    const buttonBox = await button.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
  }
}

async function nativeBeforeUnloadIsBlocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    // Exercise the real listener without attempting to close the test tab.
    // Actual browser dialogs are user-activation dependent by design.
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test("desktop Workspace opens an editable document directly and can repeat the handoff", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/pdf", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(EDITABLE_TWO_PAGE_PDF);
  await expect(page.getByRole("heading", { name: "Choose your next step.", exact: true })).toBeVisible();

  for (let visit = 0; visit < 2; visit += 1) {
    await page.getByRole("button", { name: /^Edit/ }).click();
    await expect(page).toHaveURL(/\/pdf\/edit$/);
    await expectConnectedEditor(page);
    await expect(page.locator('div[role="button"][aria-label^="Editable text: "][aria-label*="Employee record"]').first()).toBeVisible({ timeout: 90_000 });
    const identity = page.locator("[data-workspace-document-identity]");
    await expect(identity.locator("[data-workspace-document-filename]")).toHaveAttribute("title", "editable-two-page.pdf");
    await expect(identity.locator("[data-workspace-document-pages]")).toHaveText("2 pages");
    await expect(identity).toHaveAttribute("data-workspace-revision-number", "0");
    await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(false);

    await page.goBack();
    await expect(page).toHaveURL(/\/pdf$/);
    await expect(page.getByRole("heading", { name: "Choose your next step.", exact: true })).toBeVisible();
  }
});

test("upload once can switch tools immediately and Finish exports the latest materialized revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "PDF Workspace", exact: true }),
  ).toBeVisible();

  const journey = page.locator('[data-workspace-onboarding="true"]');
  await expect(journey).toHaveAttribute("data-workspace-onboarding-stage", "upload");
  await expect(journey.locator('[data-workspace-step="upload"]')).toHaveAttribute(
    "aria-current", "step",
  );

  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);

  await expect(
    page.getByRole("heading", { name: "Choose your next step.", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(journey).toHaveAttribute("data-workspace-onboarding-stage", "work");
  await expect(journey.locator('[data-workspace-step="upload"]')).toHaveAttribute(
    "data-workspace-step-status", "complete",
  );
  await expect(journey.locator('[data-workspace-step="work"]')).toHaveAttribute(
    "aria-current", "step",
  );
  await expect(journey.locator('[data-workspace-step="finish"]')).toHaveAttribute(
    "data-workspace-step-status", "upcoming",
  );
  await page.getByRole("button", { name: /^Pages/ }).click();
  await expect(page).toHaveURL(/\/pdf\/organize$/);

  const workspace = page.locator("[data-workspace-lifecycle]");
  await expect(workspace).toHaveAttribute("data-workspace-lifecycle", "ready", {
    timeout: 90_000,
  });

  const nav = page.locator("[data-workspace-mobile-nav]");
  await expect(nav).toBeVisible();

  // The persistent identity comes from the connected revision, not new storage.
  const identity = page.locator("[data-workspace-document-identity]");
  await expect(identity).toBeVisible();
  await expect(identity.locator("[data-workspace-document-pages]")).toHaveText("2 pages");
  await expect(identity.locator("[data-workspace-document-filename]")).toHaveAttribute("title", /\.pdf$/i);
  await expect(identity.locator("[data-workspace-document-size]")).toContainText(/(?:B|KB|MB)$/);
  await expect(identity.locator("[data-workspace-document-revision]")).toContainText(/Revision \d+/);
  // A clean upload must never prompt when closing or refreshing.
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(false);
  const initialRevision = Number(await identity.getAttribute("data-workspace-revision-number"));
  expect(Number.isSafeInteger(initialRevision)).toBe(true);
  await identity.getByText("Full details").click();
  await expect(identity.locator("[data-workspace-document-full-description]")).toBeVisible();

  // The PDF was uploaded once on the visible /pdf hybrid Workspace entry.
  // Switching tools does not require Save/Download/Continue first.
  await clickWorkspaceNav(page, "Edit");
  await expect(page).toHaveURL(/\/pdf\/edit$/);
  await expectConnectedEditor(page);
  await expect(identity).toHaveAttribute("data-workspace-revision-number", String(initialRevision));

  await clickWorkspaceNav(page, "Pages");
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
    "data-workspace-lifecycle",
    "ready",
    { timeout: 90_000 },
  );

  await page.getByRole("button", { name: "Rotate right" }).first().click();
  // Local edits are protected immediately, before the first Save/materialization.
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(true);
  await page.getByRole("button", { name: "Save organized PDF" }).click();
  await expect(page.getByText("Organized PDF ready")).toBeVisible({
    timeout: 90_000,
  });

  // Changes in the shared document must activate the native protection.
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page), { timeout: 30_000 }).toBe(true);

  // The identity must follow the newly materialized revision in-place.
  await expect.poll(async () => Number(await identity.getAttribute("data-workspace-revision-number"))).toBeGreaterThan(initialRevision);
  const savedRevision = Number(await identity.getAttribute("data-workspace-revision-number"));
  const savedFileName = await identity.locator("[data-workspace-document-filename]").getAttribute("title");
  expect(savedFileName).toBeTruthy();

  // Every route mount gets a fresh one-shot handoff. Repeatedly enter Edit
  // after a real page operation and verify it retains the latest revision.
  for (let visit = 0; visit < 2; visit += 1) {
    await clickWorkspaceNav(page, "Edit");
    await expect(page).toHaveURL(/\/pdf\/edit$/);
    await expectConnectedEditor(page);
    await expect(identity).toHaveAttribute("data-workspace-revision-number", String(savedRevision));
    await expect(identity.locator("[data-workspace-document-pages]")).toHaveText("2 pages");
    await expect(identity.locator("[data-workspace-document-filename]")).toHaveAttribute("title", savedFileName!);

    await clickWorkspaceNav(page, "Pages");
    await expect(page).toHaveURL(/\/pdf\/organize$/);
    await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
      "data-workspace-lifecycle", "ready", { timeout: 90_000 },
    );
  }

  // Do not click a Continue-with-this-PDF action. The successful result is
  // auto-materialized, so persistent Workspace navigation must use it.
  await clickWorkspaceNav(page, "Finish");
  await expect(page).toHaveURL(/\/pdf\/finish$/);
  const finishJourney = page.locator('[data-workspace-onboarding="true"]');
  await expect(finishJourney).toHaveAttribute("data-workspace-onboarding-stage", "finish");
  await expect(finishJourney.locator('[data-workspace-step="finish"]')).toHaveAttribute(
    "aria-current", "step",
  );
  await expect(finishJourney.locator('[data-workspace-step="work"]')).toHaveAttribute(
    "data-workspace-step-status", "complete",
  );
  await expect(identity).toHaveAttribute("data-workspace-revision-number", String(savedRevision));
  await expect(identity.locator("[data-workspace-document-pages]")).toHaveText("2 pages");
  // Batch D1: Finish previews the current revision page (bounded,
  // decorative image, page label as text) without blocking download.
  const finishPreview = page.locator("[data-workspace-finish-preview]");
  await expect(finishPreview).toBeVisible();
  await expect(finishPreview).toHaveAttribute(
    "data-workspace-finish-preview-status",
    "ready",
    { timeout: 30_000 },
  );
  await expect(finishPreview).toContainText(/Page [12] of 2/);
  await expect
    .poll(() =>
      finishPreview
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);
  // Client-side tool navigation preserves the dirty Workspace and its guard.
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(true);

  // Phase 13: a page rotation is intentionally not a portable Flow action.
  await expect(page.getByRole("heading", { name: "Create a reusable Flow" })).toBeVisible();
  await page.getByRole("button", { name: "Review reusable steps" }).click();
  await expect(page.getByText(/No portable Flow steps are available/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download Flow template (JSON)" })).toHaveCount(0);

  // Batch D1: the button enters a verifying busy state while the
  // exact download bytes are re-parsed, before any click/download.
  // A MutationObserver records it deterministically even though
  // verification of this small PDF completes quickly.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent?.trim() === "Download PDF",
    );
    const states: string[] = [];
    (window as unknown as { __finishBusyStates: string[] }).__finishBusyStates =
      states;
    if (!button) return;
    const record = () =>
      states.push(
        `${button.textContent?.trim()}|${button.disabled}|${button.getAttribute("aria-busy")}`,
      );
    record();
    new MutationObserver(record).observe(button, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).not.toBeNull();
  const busyStates = await page.evaluate(
    () =>
      (window as unknown as { __finishBusyStates: string[] })
        .__finishBusyStates,
  );
  expect(
    busyStates.some((state) => state.startsWith("Verifying…|true|true")),
  ).toBe(true);
  await expect(
    page.getByText("Verified — download prepared. Your workspace stays open."),
  ).toBeVisible();

  const output = await PDFDocument.load(await readFile(outputPath!));
  expect(output.getPageCount()).toBe(2);
  expect(((output.getPage(0).getRotation().angle % 360) + 360) % 360).toBe(90);
  // Finish successfully marks the existing session clean; no unload prompt.
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(false);
});

test("connected PDF Workspace keeps dedicated mobile navigation usable across target widths and landscape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openConnectedWorkspace(page);

  for (const [width, height] of [
    [430, 860],
    [390, 844],
    [375, 812],
    [360, 800],
    [320, 700],
    [844, 390],
  ] as const) {
    await expectMobileNavFits(page, width, height);
  }

  await clickWorkspaceNav(page, "More");

  const more = page.locator("#workspace-mobile-more");
  await expect(more).toBeVisible();
  for (const label of ["Sign", "Add", "Compress"]) {
    await expect(
      more.getByRole("button", { name: new RegExp("^" + label) }),
    ).toBeVisible();
  }

  await page.keyboard.press("Escape");
  await expect(more).toBeHidden();

  await clickWorkspaceNav(page, "Pages");
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(
    page
      .locator("[data-workspace-mobile-nav]")
      .getByRole("button", { name: "Pages", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  await page
    .locator("[data-workspace-mobile-nav]")
    .getByRole("button", { name: "Finish", exact: true })
    .click();
  await expect(page).toHaveURL(/\/pdf\/finish$/);
  await expect(page.getByRole("heading", { name: "Finish", exact: true })).toBeVisible();
  await expect(
    page
      .locator("[data-workspace-mobile-nav]")
      .getByRole("button", { name: "Finish", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.locator("[data-workspace-mobile-nav]")).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue(
          "--workspace-mobile-nav-offset",
        ),
      ),
    )
    .toBe("");
});

test("Batch B More opens one modal bottom sheet with tools and document panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openConnectedWorkspace(page);

  const nav = page.locator("[data-workspace-mobile-nav]");
  const moreButton = nav.getByRole("button", { name: "More", exact: true });
  await expect(moreButton).toHaveAttribute("aria-haspopup", "dialog");
  await expect(moreButton).toHaveAttribute("aria-expanded", "false");

  await clickWorkspaceNav(page, "More");

  // Exactly one sheet, modal and labelled; More tools and the
  // contextual document panel are sections of it, not two patterns.
  const sheet = page.getByRole("dialog", { name: "More tools" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-modal", "true");
  await expect(page.locator("[data-workspace-sheet]")).toHaveCount(1);
  await expect(moreButton).toHaveAttribute("aria-expanded", "true");
  for (const label of ["Sign", "Add", "Compress"]) {
    await expect(
      sheet.getByRole("button", { name: new RegExp("^" + label) }),
    ).toBeVisible();
  }
  const panelSection = sheet.locator(
    "[data-workspace-context-panel-sheet]",
  );
  await expect(panelSection).toBeVisible({ timeout: 30_000 });
  await expect(panelSection).toHaveCount(1);
  await expect(
    panelSection.locator("[data-workspace-panel-filename]"),
  ).not.toBeEmpty();
  await expect(
    panelSection.getByRole("button", { name: "Review & finish" }),
  ).toBeVisible();

  // Sheet fits the phone viewport and locks body scroll while open.
  // Poll: the enter transition settles the sheet onto the bottom edge.
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return box ? box.y + box.height : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(845);
  const sheetBox = await sheet.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(sheetBox!.x).toBeGreaterThanOrEqual(0);
  expect(sheetBox!.x + sheetBox!.width).toBeLessThanOrEqual(391);
  await expect
    .poll(() => page.evaluate(() => document.body.style.overflow))
    .toBe("hidden");

  // Focus starts on the close button and Tab is trapped in the sheet:
  // Shift+Tab wraps to the last control, Tab wraps back to Close.
  const closeButton = sheet.getByRole("button", {
    name: "Close more tools",
  });
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    panelSection.getByRole("button", { name: "Review & finish" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeButton).toBeFocused();

  // Esc closes, restores scroll and returns focus to More.
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-workspace-sheet]")).toHaveCount(0);
  await expect(moreButton).toHaveAttribute("aria-expanded", "false");
  await expect(moreButton).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.body.style.overflow))
    .toBe("");

  // Backdrop tap closes with the same focus return.
  await clickWorkspaceNav(page, "More");
  await expect(sheet).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(page.locator("[data-workspace-sheet]")).toHaveCount(0);
  await expect(moreButton).toBeFocused();

  // Crossing to desktop closes the sheet instead of leaving a hidden
  // modal holding the scroll lock.
  await clickWorkspaceNav(page, "More");
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator("[data-workspace-sheet]")).toHaveCount(0);
  await expect(nav).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.body.style.overflow))
    .toBe("");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toBeVisible();

  // Navigating from the sheet closes it and keeps the four-item nav.
  await clickWorkspaceNav(page, "More");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Sign/ }).click();
  await expect(page).toHaveURL(/\/pdf\/sign$/);
  await expect(page.locator("[data-workspace-sheet]")).toHaveCount(0);
  for (const label of ["Edit", "Pages", "More", "Finish"]) {
    await expect(
      nav.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  }
  await expect(moreButton).toHaveAttribute("aria-current", "page");
});

test("Phase 13 creator reviews completed local compression and downloads only portable JSON", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf/compress", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  // Analysis may recommend High quality for this fixture. Choose Balanced
  // explicitly to prove that the creator preserves an actual user setting.
  const balancedProfile = page.getByRole("button", { name: /Balanced/ });
  await expect(balancedProfile).toBeVisible({ timeout: 90_000 });
  await balancedProfile.click();
  await expect(balancedProfile).toHaveAttribute("aria-pressed", "true");
  const compressButton = page.getByRole("button", { name: "Compress PDF", exact: true });
  await expect(compressButton).toBeEnabled({ timeout: 90_000 });
  await compressButton.click();

  // A successful real engine result must materialize before the creator can
  // derive anything from the session; no test-only document state injection.
  const continuation = page.getByRole("region", { name: "Continue with this PDF" });
  await expect(continuation).toBeVisible({ timeout: 120_000 });
  await continuation.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page).toHaveURL(/\/pdf\/finish$/);

  await page.getByRole("button", { name: "Review reusable steps" }).click();
  await expect(page.getByRole("heading", { name: "Template preview" })).toBeVisible();
  await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
  const save = page.getByRole("button", { name: "Download Flow template (JSON)" });
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: /I reviewed the steps/ }).check();
  await expect(save).toBeEnabled();

  const downloadPromise = page.waitForEvent("download");
  await save.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("lumeo-flow-v1.json");
  const bytes = await readFile((await download.path())!);
  const jsonText = bytes.toString("utf8");
  expect(JSON.parse(jsonText)).toEqual({
    version: 1,
    steps: [{
      type: "optimize.compress",
      area: "optimize",
      scope: "document",
      options: { mode: "quality", profile: "balanced" },
    }],
  });
  expect(jsonText).not.toMatch(/filename|sourceId|documentId|originalBytes|outputBytes|pdfBytes|https?:\/\//i);
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
});


// Exercises the real UI -> browser Worker -> native PDF -> Download path across
// Chromium, Firefox and WebKit in the existing release gate. No remote PDF upload.
test("Merge PDF worker downloads native rotated pages with searchable text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = await PDFDocument.create();
  const firstFont = await first.embedFont(StandardFonts.Helvetica);
  first.addPage([420, 600]).drawText("NATIVE ALPHA TEXT", { x: 40, y: 530, size: 18, font: firstFont });
  const second = await PDFDocument.create();
  const secondFont = await second.embedFont(StandardFonts.Helvetica);
  second.addPage([600, 360]).drawText("NATIVE BETA TEXT", { x: 40, y: 290, size: 18, font: secondFont });

  await page.goto("/pdf/merge", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles([
    { name: "native-alpha.pdf", mimeType: "application/pdf", buffer: Buffer.from(await first.save()) },
    { name: "native-beta.pdf", mimeType: "application/pdf", buffer: Buffer.from(await second.save()) },
  ]);

  const rotateButton = page.getByRole("button", { name: "Rotate native-alpha.pdf right" });
  await expect(rotateButton).toBeAttached({ timeout: 30_000 });
  await rotateButton.click();
  // The file metadata is intentionally visually hidden on narrow mobile
  // layouts, but must still reflect the native rotation state.
  await expect(page.getByText(/Rotated 90°/)).toHaveCount(1);

  await page.getByRole("button", { name: "Merge PDFs", exact: true }).click();
  const downloadButton = page.getByRole("button", { name: "Download merged PDF" });
  await expect(downloadButton).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await downloadButton.click();
  const download = await downloadPromise;
  const outputPath = await download.path();
  expect(outputPath).toBeTruthy();
  const resultBytes = await readFile(outputPath!);
  const merged = await PDFDocument.load(resultBytes);
  expect(merged.getPageCount()).toBe(2);
  expect(merged.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0]);
  expect(merged.getPages().map((p) => p.getSize())).toEqual([
    { width: 420, height: 600 },
    { width: 600, height: 360 },
  ]);

  // PDF.js must still see real, selectable text on each native PDF page.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(resultBytes), useSystemFonts: true });
  const doc = await task.promise;
  const textA = await (await doc.getPage(1)).getTextContent();
  const textB = await (await doc.getPage(2)).getTextContent();
  expect(textA.items.map((item) => "str" in item ? item.str : "").join(" ")).toContain("NATIVE ALPHA TEXT");
  expect(textB.items.map((item) => "str" in item ? item.str : "").join(" ")).toContain("NATIVE BETA TEXT");
});


// Generate an actual JPEG using each target browser's native encoder.
// This independently tests real browser image compatibility without a
// hand-written JPEG payload or a new external test dependency.
async function makePdfWithCompressibleImage(page: Page, label: string) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable in browser fixture");
    const gradient = ctx.createLinearGradient(0, 0, 640, 640);
    gradient.addColorStop(0, "#264653");
    gradient.addColorStop(0.5, "#f4a261");
    gradient.addColorStop(1, "#e76f51");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 640, 640);
    for (let i = 0; i < 35; i++) {
      ctx.fillStyle = `rgba(${(i * 23) % 256}, ${(i * 41) % 256}, 80, 0.4)`;
      ctx.beginPath();
      ctx.arc((i * 79) % 640, (i * 117) % 640, 16 + (i * 7) % 100, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas.toDataURL("image/jpeg", 0.98);
  });
  if (!dataUrl.startsWith("data:image/jpeg;base64,")) {
    throw new Error("Browser JPEG fixture encoding failed");
  }
  const jpegBytes = Buffer.from(dataUrl.slice("data:image/jpeg;base64,".length), "base64");
  if (jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8 ||
      jpegBytes[jpegBytes.length - 2] !== 0xff || jpegBytes[jpegBytes.length - 1] !== 0xd9) {
    throw new Error("Browser JPEG fixture did not have valid SOI/EOI markers");
  }
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const image = await pdf.embedJpg(jpegBytes);
  const firstPage = pdf.addPage([350, 500]);
  firstPage.drawText(label, { x: 32, y: 430, size: 16, font });
  firstPage.drawImage(image, { x: 50, y: 50, width: 200, height: 200 });
  return Buffer.from(await pdf.save());
}

test("Compress PDF shared worker creates downloadable valid PDF with native text", async ({ page }) => {
  const input = await makePdfWithCompressibleImage(page, "SHARED COMPRESS SOURCE");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pdf/compress", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles({
    name: "shared-compress.pdf", mimeType: "application/pdf", buffer: input,
  });
  const compress = page.getByRole("button", { name: "Compress PDF", exact: true });
  await expect(compress).toBeVisible({ timeout: 90_000 });
  await compress.click();
  const download = page.getByRole("button", { name: "Download compressed PDF" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await download.click();
  const output = await downloadPromise;
  const result = await readFile((await output.path())!);
  expect(result.byteLength).toBeLessThanOrEqual(input.byteLength);
  const document = await PDFDocument.load(result);
  expect(document.getPageCount()).toBe(1);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(result), useSystemFonts: true }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  expect(content.items.map((item) => "str" in item ? item.str : "").join(" ")).toContain("SHARED COMPRESS SOURCE");
});

test("Merge PDF optional smart optimisation uses shared worker without changing pages", async ({ page }) => {
  const first = await makePdfWithCompressibleImage(page, "SHARED MERGE ALPHA");
  const second = await makePdfWithCompressibleImage(page, "SHARED MERGE BETA");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pdf/merge", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles([
    { name: "merge-a.pdf", mimeType: "application/pdf", buffer: first },
    { name: "merge-b.pdf", mimeType: "application/pdf", buffer: second },
  ]);
  const quality = page.getByLabel("PDF optimisation");
  await expect(quality).toBeVisible({ timeout: 30_000 });
  await quality.selectOption("recommended");
  await page.getByRole("button", { name: "Merge PDFs", exact: true }).click();
  const download = page.getByRole("button", { name: "Download merged PDF" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await download.click();
  const saved = await downloadPromise;
  const result = await readFile((await saved.path())!);
  const document = await PDFDocument.load(result);
  expect(document.getPageCount()).toBe(2);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(result), useSystemFonts: true }).promise;
  const pageTexts: string[] = [];
  for (let i = 1; i <= 2; i++) {
    const t = await (await doc.getPage(i)).getTextContent();
    pageTexts.push(t.items.map((item) => "str" in item ? item.str : "").join(" "));
  }
  expect(pageTexts[0]).toContain("SHARED MERGE ALPHA");
  expect(pageTexts[1]).toContain("SHARED MERGE BETA");
});

test("Phase 09 Merge PDF preview keeps focus inside the dialog and returns it on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([350, 480]).drawText("KEYBOARD PREVIEW FIDELITY", {
    x: 24, y: 420, size: 14, font,
  });
  await page.goto("/pdf/merge", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles({
    name: "keyboard-merge.pdf", mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const opener = page.getByRole("button", { name: "Preview keyboard-merge.pdf" });
  await expect(opener).toBeVisible({ timeout: 30_000 });
  await opener.focus();
  await opener.press("Enter");

  const dialog = page.getByRole("dialog", { name: "keyboard-merge.pdf preview" });
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const rotateRight = dialog.getByRole("button", { name: "Rotate keyboard-merge.pdf right" });
  const rotateLeft = dialog.getByRole("button", { name: "Rotate keyboard-merge.pdf left" });
  await expect(close).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(rotateRight).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(rotateLeft).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(rotateRight).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("Phase 13 cross-browser five-page native Merge preserves invoice and report text, geometry and order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const createDocument = async (label: string, count: number, size: [number, number]) => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < count; i++) {
      const sheet = pdf.addPage(size);
      sheet.drawText(`${label} SHEET ${i + 1}`, { x: 32, y: size[1] - 75, size: 14, font });
      for (let line = 0; line < 8; line++) {
        sheet.drawText(`LINE ${line + 1} / DOC ${label}`, {
          x: 32, y: size[1] - 120 - line * 24, size: 10, font,
        });
      }
    }
    return Buffer.from(await pdf.save({ useObjectStreams: false }));
  };
  const report = await createDocument("REPORT", 3, [420, 600]);
  const invoice = await createDocument("INVOICE", 2, [612, 792]);
  await page.goto("/pdf/merge", { waitUntil: "domcontentloaded" });
  const upload = page.locator('input[type="file"][data-upload-client-ready="true"]').first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles([
    { name: "report.pdf", mimeType: "application/pdf", buffer: report },
    { name: "invoice.pdf", mimeType: "application/pdf", buffer: invoice },
  ]);
  const moveInvoice = page.getByRole("button", { name: "Move invoice.pdf up" });
  await expect(moveInvoice).toBeVisible({ timeout: 30_000 });
  await moveInvoice.click();
  const rotateReport = page.getByRole("button", { name: "Rotate report.pdf right" });
  await expect(rotateReport).toBeAttached({ timeout: 30_000 });
  await rotateReport.click();
  await page.getByRole("button", { name: "Merge PDFs", exact: true }).click();
  const downloadButton = page.getByRole("button", { name: "Download merged PDF" });
  await expect(downloadButton).toBeVisible({ timeout: 90_000 });
  const pending = page.waitForEvent("download");
  await downloadButton.click();
  const saved = await pending;
  const result = await readFile((await saved.path())!);
  const merged = await PDFDocument.load(result);
  expect(merged.getPageCount()).toBe(5);
  expect(merged.getPages().map((sheet) => sheet.getSize())).toEqual([
    { width: 612, height: 792 }, { width: 612, height: 792 },
    { width: 420, height: 600 }, { width: 420, height: 600 },
    { width: 420, height: 600 },
  ]);
  expect(merged.getPages().map((sheet) => sheet.getRotation().angle)).toEqual([0, 0, 90, 90, 90]);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(result), useSystemFonts: true });
  try {
    const document = await task.promise;
    const labels = [];
    for (let i = 1; i <= document.numPages; i++) {
      const content = await (await document.getPage(i)).getTextContent();
      labels.push(content.items.map(item => "str" in item ? item.str : "").join(" "));
    }
    expect(labels[0]).toContain("INVOICE SHEET 1");
    expect(labels[1]).toContain("INVOICE SHEET 2");
    expect(labels[2]).toContain("REPORT SHEET 1");
    expect(labels[4]).toContain("REPORT SHEET 3");
  } finally {
    await task.destroy();
  }
});

test("unified header and status bar preserve the Sign page and download the current revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/pdf", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  await expect(
    page.getByRole("heading", { name: "Choose your next step.", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Pages/ }).click();
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
    "data-workspace-lifecycle",
    "ready",
    { timeout: 90_000 },
  );

  const header = page.locator("[data-workspace-header]");
  await expect(header).toBeVisible();
  await expect(
    header.locator("[data-workspace-document-pages]"),
  ).toHaveText("2 pages");
  const toolsNav = header.getByRole("navigation", { name: "Workspace tools" });
  await expect(
    toolsNav.getByRole("button", { name: "Pages", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    toolsNav.getByRole("button", { name: "Compress", exact: true }),
  ).toHaveCount(0);

  // Identity and history appear exactly once: the legacy Organize
  // header/status/toolbar duplication is suppressed under unified chrome.
  await expect(
    page.getByRole("heading", { name: "Organize PDF", exact: true }),
  ).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Revert workspace revision", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Restore workspace revision", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Start new", exact: true })).toBeVisible();

  const status = page.locator("[data-workspace-status-bar]");
  await expect(status).toBeVisible();
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 1 / 2",
  );
  // Chip shows zoom only; the pressed Fit width button names the
  // mode (no duplicated "Fit width" chip + button).
  await expect(status.locator("[data-workspace-view-chip]")).toHaveText("100%");
  await expect(
    status.getByRole("button", { name: "Fit width" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Batch A desktop shell: rail + contextual panel beside Pages,
  // rail click moves the shared current page, zoom resizes the grid.
  const rail = page.locator("[data-workspace-thumbnail-rail]");
  const panel = page.locator("[data-workspace-context-panel]");
  await expect(rail).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(panel.locator("[data-workspace-panel-filename]")).toContainText(
    ".pdf",
  );
  await rail.getByRole("button", { name: "Go to page 2" }).click();
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 2 / 2",
  );
  await expect(
    page.locator('[data-organize-current="true"]'),
  ).toHaveCount(1);
  await status.getByRole("button", { name: "Zoom in" }).click();
  await expect(status.locator("[data-workspace-view-chip]")).toContainText(
    "125%",
  );
  await expect(page.locator("[data-organize-grid]")).toHaveAttribute(
    "data-organize-min-card",
    "165",
  );
  // Cards stay usable between rail and panel: never squeezed.
  const firstCard = page
    .locator("[data-organize-grid] [role='listitem']")
    .first();
  const cardBox = await firstCard.boundingBox();
  expect(cardBox?.width ?? 0).toBeGreaterThanOrEqual(110);
  await status.getByRole("button", { name: "Fit width" }).click();
  await expect(page.locator("[data-organize-grid]")).toHaveAttribute(
    "data-organize-min-card",
    "132",
  );
  // Collapse/expand both shell columns.
  await rail.getByRole("button", { name: "Hide page thumbnails" }).click();
  await expect(rail).toHaveAttribute("data-collapsed", "true");
  await rail.getByRole("button", { name: "Show page thumbnails" }).click();
  await panel.getByRole("button", { name: "Hide document panel" }).click();
  await expect(panel).toHaveAttribute("data-collapsed", "true");
  await panel.getByRole("button", { name: "Show document panel" }).click();
  await rail.getByRole("button", { name: "Go to page 1" }).click();
  await status.getByRole("button", { name: "Next page" }).click();
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 2 / 2",
  );

  // The preserved page moves the wired Sign canvas on arrival.
  await toolsNav.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page).toHaveURL(/\/pdf\/sign$/);
  await expect(
    page.getByRole("img", { name: "Page 2 preview", exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 2 / 2",
  );

  // Status Prev moves Sign back; Sign's own pager updates the status bar.
  await status.getByRole("button", { name: "Previous page" }).click();
  await expect(
    page.getByRole("img", { name: "Page 1 preview", exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Next →", exact: true }).click();
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 2 / 2",
  );

  // Sign zoom genuinely scales the stage inside its frame.
  const stage = page.locator("[data-sign-stage]");
  const fitBox = await stage.boundingBox();
  await status.getByRole("button", { name: "Zoom in" }).click();
  await expect(status.locator("[data-workspace-view-chip]")).toContainText(
    "125%",
  );
  await expect
    .poll(async () => (await stage.boundingBox())?.width ?? 0)
    .toBeGreaterThan((fitBox?.width ?? 0) * 1.15);
  await status.getByRole("button", { name: "Fit page" }).click();
  await expect(status.locator("[data-workspace-view-chip]")).toHaveText("100%");
  await expect(
    status.getByRole("button", { name: "Fit page" }),
  ).toHaveAttribute("aria-pressed", "true");
  await status.getByRole("button", { name: "Fit width" }).click();

  // Edit arrival keeps the shared page: canvas and status agree
  // (verifier defect: status Page 2, Edit canvas page 1).
  await toolsNav.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page).toHaveURL(/\/pdf\/edit$/);
  await expect(
    page.getByRole("img", { name: "Page 2 preview", exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  await expect(status.locator("[data-workspace-status-page]")).toHaveText(
    "Page 2 / 2",
  );
  await toolsNav.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page).toHaveURL(/\/pdf\/sign$/);
  await expect(
    page.getByRole("img", { name: "Page 2 preview", exact: true }),
  ).toBeVisible({ timeout: 90_000 });

  // Header Download exports the current materialized revision.
  const downloadPromise = page.waitForEvent("download");
  await header
    .getByRole("button", { name: "Download current PDF revision" })
    .click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);

  // Finish owns the only primary Download PDF; status bar hides there.
  await toolsNav.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page).toHaveURL(/\/pdf\/finish$/);
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(1);
  await expect(page.locator("[data-workspace-status-bar]")).toHaveCount(0);
  await expect(page.locator("[data-workspace-thumbnail-rail]")).toHaveCount(0);
  await expect(page.locator("[data-workspace-context-panel]")).toHaveCount(0);
  await expect(
    header.getByRole("button", { name: "Download current PDF revision" }),
  ).toHaveCount(0);

  // Phone width: header compacts without horizontal overflow and the
  // bottom mobile nav is unchanged.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(header).toBeVisible();
  const filenameBox = await header
    .locator("[data-workspace-document-filename]")
    .boundingBox();
  const pagesBox = await header
    .locator("[data-workspace-document-pages]")
    .boundingBox();
  expect(filenameBox).not.toBeNull();
  expect(pagesBox).not.toBeNull();
  // Long filename gets a readable row and never overlaps the metadata.
  expect(filenameBox!.width).toBeGreaterThan(120);
  expect(filenameBox!.y + filenameBox!.height).toBeLessThanOrEqual(pagesBox!.y + 1);
  // Rail/panel are desktop-only even on a rail route at phone width.
  await clickWorkspaceNav(page, "Pages");
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-thumbnail-rail]")).toHaveCount(0);
  await expect(page.locator("[data-workspace-context-panel]")).toHaveCount(0);
  await expectMobileNavFits(page, 390, 844);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.viewportWidth + 1);
});

test("dirty draft navigation confirms with Stay default; clean navigation never prompts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  await expect(
    page.getByRole("heading", { name: "Choose your next step.", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Pages/ }).click();
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
    "data-workspace-lifecycle",
    "ready",
    { timeout: 90_000 },
  );

  const dialog = page.getByRole("alertdialog");
  // Clean draft: switching tools is immediate, no dialog.
  await clickWorkspaceNav(page, "Edit");
  await expect(page).toHaveURL(/\/pdf\/edit$/);
  await expectConnectedEditor(page);
  await expect(dialog).toHaveCount(0);
  await clickWorkspaceNav(page, "Pages");
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
    "data-workspace-lifecycle",
    "ready",
    { timeout: 90_000 },
  );
  await expect(dialog).toHaveCount(0);

  // Dirty draft: leaving must confirm, Stay keeps the draft in place.
  await page.getByRole("button", { name: "Rotate right" }).first().click();
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(true);
  await clickWorkspaceNav(page, "Edit");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Leave without applying?");
  await expect(
    dialog.getByRole("button", { name: "Stay", exact: true }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect.poll(() => nativeBeforeUnloadIsBlocked(page)).toBe(true);

  // Escape also means Stay.
  await clickWorkspaceNav(page, "Edit");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/pdf\/organize$/);

  // Discard navigates and clears the stale draft guard.
  await clickWorkspaceNav(page, "Edit");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Discard and continue", exact: true })
    .click();
  await expect(page).toHaveURL(/\/pdf\/edit$/);
  await expectConnectedEditor(page);
  await expect(dialog).toHaveCount(0);
});

test("Finish download surfaces sign honesty once per document, then downloads directly", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/pdf/sign", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  const addInitials = page.getByRole("button", {
    name: "+ Initials",
    exact: true,
  });
  await expect(addInitials).toBeVisible({ timeout: 90_000 });
  await addInitials.click();
  const placed = page.locator(
    '[role="button"][aria-label*="initials element"]',
  );
  await expect(placed).toHaveCount(1, { timeout: 30_000 });
  page.once("dialog", (prompt) => void prompt.accept("GG"));
  // The edit prompt is bound to the element's inner text surface.
  // Dispatch dblclick directly: a physical double-click's second press
  // lands on the selected element's floating Duplicate/Delete toolbar.
  await placed.locator("div").first().dispatchEvent("dblclick");
  await expect(placed).toContainText("GG");
  await page.getByRole("button", { name: "Sign PDF", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Download signed PDF", exact: true }),
  ).toBeVisible({ timeout: 90_000 });

  const continueSection = page.getByLabel("Continue with this PDF");
  await continueSection
    .getByRole("button", { name: "Finish", exact: true })
    .click();
  await expect(page).toHaveURL(/\/pdf\/finish$/);

  const dialog = page.getByRole("alertdialog");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Signature becomes part of the page");
  await expect(dialog).toContainText(
    "not a digital or cryptographic signature",
  );
  const firstDownload = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  await firstDownload;
  await expect(dialog).toHaveCount(0);

  // Acknowledged once per document: the next download is direct.
  const secondDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  await secondDownload;
  await expect(dialog).toHaveCount(0);
});

test("Finish secondary exports download text, JPG ZIP and Word without changing the revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  await expect(
    page.getByRole("heading", { name: "Choose your next step.", exact: true }),
  ).toBeVisible({ timeout: 30_000 });

  // Enter a workspace tool first; Finish is reached through the
  // persistent workspace navigation (same pattern as the upload-once
  // journey above), not from the choose-next-step screen.
  await page.getByRole("button", { name: /^Pages/ }).click();
  await expect(page).toHaveURL(/\/pdf\/organize$/);
  await expect(page.locator("[data-workspace-lifecycle]")).toHaveAttribute(
    "data-workspace-lifecycle",
    "ready",
    { timeout: 90_000 },
  );
  await clickWorkspaceNav(page, "Finish");
  await expect(page).toHaveURL(/\/pdf\/finish$/);
  const exportsSection = page.locator("[data-workspace-secondary-exports]");
  await expect(exportsSection).toBeVisible({ timeout: 30_000 });
  await expect(
    exportsSection.getByRole("heading", { name: "Export another format" }),
  ).toBeVisible();

  const identity = page.locator("[data-workspace-document-identity]");
  const revisionBefore = await identity.getAttribute(
    "data-workspace-revision-number",
  );
  expect(revisionBefore).not.toBeNull();

  // Extract text (.txt) from the current revision.
  const textDownloadPromise = page.waitForEvent("download", {
    timeout: 90_000,
  });
  await exportsSection
    .getByRole("button", { name: "Download .txt", exact: true })
    .click();
  const textDownload = await textDownloadPromise;
  expect(textDownload.suggestedFilename()).toMatch(/-text\.txt$/);
  const textPath = await textDownload.path();
  expect(textPath).not.toBeNull();
  const textContent = await readFile(textPath!, "utf8");
  expect(textContent).toContain("--- Page 1 ---");
  expect(textContent).toContain("Employee record");
  expect(textContent).toContain("Second page record");
  await expect(exportsSection.getByText("Text download prepared.")).toBeVisible();
  await expect(identity).toHaveAttribute(
    "data-workspace-revision-number",
    revisionBefore!,
  );

  // JPG images: all pages at 150 DPI in one ZIP.
  const zipDownloadPromise = page.waitForEvent("download", {
    timeout: 90_000,
  });
  await exportsSection
    .getByRole("button", { name: "Download ZIP", exact: true })
    .click();
  const zipDownload = await zipDownloadPromise;
  expect(zipDownload.suggestedFilename()).toMatch(/-pages\.zip$/);
  const zipPath = await zipDownload.path();
  expect(zipPath).not.toBeNull();
  const zipBytes = await readFile(zipPath!);
  expect(zipBytes.subarray(0, 2).toString("latin1")).toBe("PK");
  await expect(
    exportsSection.getByText("ZIP download prepared with 2 page images."),
  ).toBeVisible();
  await expect(identity).toHaveAttribute(
    "data-workspace-revision-number",
    revisionBefore!,
  );

  // Word (.docx) via the lazy browser conversion engine.
  const wordDownloadPromise = page.waitForEvent("download", {
    timeout: 90_000,
  });
  await exportsSection
    .getByRole("button", { name: "Download .docx", exact: true })
    .click();
  const wordDownload = await wordDownloadPromise;
  expect(wordDownload.suggestedFilename()).toMatch(/\.docx$/);
  const wordPath = await wordDownload.path();
  expect(wordPath).not.toBeNull();
  const wordBytes = await readFile(wordPath!);
  expect(wordBytes.subarray(0, 2).toString("latin1")).toBe("PK");
  await expect(
    exportsSection.getByText("Word download prepared."),
  ).toBeVisible();
  await expect(identity).toHaveAttribute(
    "data-workspace-revision-number",
    revisionBefore!,
  );

  // Failure isolation in reverse: the primary download still works
  // after every side-export, and Finish is still functional.
  const pdfDownloadPromise = page.waitForEvent("download", {
    timeout: 90_000,
  });
  await page.getByRole("button", { name: "Download PDF" }).click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
  const pdfPath = await pdfDownload.path();
  const output = await PDFDocument.load(await readFile(pdfPath!));
  expect(output.getPageCount()).toBe(2);
});

test("standalone Extract Text still extracts and downloads after engine extraction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf/extract-text", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  await expect(page.getByText("2 pages extracted").first()).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText(/Employee record/).first()).toBeVisible();

  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await page.getByRole("button", { name: "Download .txt" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.txt$/);
  const content = await readFile((await download.path())!, "utf8");
  expect(content).toContain("Employee record");
  expect(content).toContain("Second page record");
});

test("standalone PDF to JPG still converts and downloads a ZIP after engine extraction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pdf/pdf-to-jpg", { waitUntil: "domcontentloaded" });
  const upload = page
    .locator('input[type="file"][data-upload-client-ready="true"]')
    .first();
  await expect(upload).toBeAttached({ timeout: 30_000 });
  await upload.setInputFiles(TWO_PAGE_PDF);
  const convert = page.getByRole("button", { name: "Convert to JPG" });
  await expect(convert).toBeVisible({ timeout: 90_000 });
  await convert.click();
  const zipButton = page.getByRole("button", { name: "Download as ZIP" });
  await expect(zipButton).toBeVisible({ timeout: 90_000 });

  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await zipButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
});
