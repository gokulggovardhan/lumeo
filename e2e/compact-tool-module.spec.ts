import { test, expect } from "@playwright/test";

// Compact essential module pilot height/a11y guard (2026-12-31).
// Budget: module height before the related-links row <=295px at
// 390x844 (35% of viewport height) and <=320px at 1280x800.
// Not wired into CI in the pilot (exact 7-path scope); run with
// `npx playwright test e2e/compact-tool-module.spec.ts --project=chromium`.
// Owner device verdict still gates any merge.

const PILOT_ROUTES = ["/pdf/pdf-to-word", "/pdf/crop", "/heic-to-jpeg"];

for (const route of PILOT_ROUTES) {
  for (const viewport of [
    { name: "mobile 390x844", width: 390, height: 844, budget: 295 },
    { name: "desktop 1280x800", width: 1280, height: 800, budget: 320 },
  ]) {
    test(`compact module on ${route} fits ${viewport.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.goto(route, { waitUntil: "domcontentloaded" });

      const module_ = page.getByTestId("compact-tool-module");
      await expect(module_).toBeVisible();
      await module_.scrollIntoViewIfNeeded();

      const moduleBox = await module_.boundingBox();
      const relatedBox = await page
        .getByTestId("compact-related")
        .boundingBox();
      expect(moduleBox).not.toBeNull();
      expect(relatedBox).not.toBeNull();
      const heightBeforeRelated = relatedBox!.y - moduleBox!.y;
      expect(heightBeforeRelated).toBeLessThanOrEqual(viewport.budget);

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);

      const links = module_.locator("a");
      const linkCount = await links.count();
      expect(linkCount).toBeGreaterThanOrEqual(4);
      for (let index = 0; index < linkCount; index += 1) {
        const box = await links.nth(index).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      const summary = module_.locator("summary");
      if ((await summary.count()) > 0) {
        const box = await summary.first().boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        await summary.first().focus();
        await expect(summary.first()).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(module_.locator("details")).toHaveAttribute("open", "");
      }

      const guides = module_.getByRole("link", { name: "PDF guides" });
      await guides.focus();
      await expect(guides).toBeFocused();
    });
  }
}

for (const route of ["/pdf/merge", "/pdf/split"]) {
  test(`compact module is absent on protected ${route}`, async ({ page }) => {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("compact-tool-module")).toHaveCount(0);
  });
}
