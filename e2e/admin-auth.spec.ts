import { expect, test, type Page } from "@playwright/test";

const adminEmail = process.env.ADMIN_E2E_EMAIL ?? "";
const adminPassword = process.env.ADMIN_E2E_PASSWORD ?? "";
const hasAdminCredentials = Boolean(adminEmail && adminPassword);

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
}

function collectUnexpectedBrowserErrors(page: Page) {
  const errors: string[] = [];

  page.on("pageerror", (error) => {
    const message = error.message;
    // WebKit can surface an aborted localhost RSC navigation as a page error
    // even after the target Admin page has rendered successfully. Ignore only
    // this exact local /admin/health RSC cancellation on Next dev (3000) or\n    // isolated Cloudflare Worker preview (8787); auth/API/page failures
    // and all production-origin errors remain fatal.
    if (
      /^\/127\.0\.0\.1:(?:3000|8787)\/admin\/health\?_rsc=[A-Za-z0-9_-]+ due to access control checks\.$/.test(
        message,
      )
    ) {
      return;
    }
    errors.push(`pageerror: ${message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      const text = message.text();
      // WebKit on the local CI origins can abort a vinext RSC *prefetch*
      // module import when the test navigates/reloads; the target page
      // still renders and every navigation assertion below must pass.
      // Ignore only this exact prefetch signature on 127.0.0.1:3000/8787.
      // Any other console error, and this signature on any other origin,
      // remains fatal.
      if (
        text ===
          "[vinext] RSC prefetch setup error: TypeError: Importing a module script failed" &&
        /^http:\/\/127\.0\.0\.1:(?:3000|8787)(?:\/|$)/.test(page.url())
      ) {
        return;
      }
      errors.push(`console.error: ${text}`);
    }
  });

  return errors;
}

async function getAdminSessionState(page: Page) {
  return page.evaluate(async () => {
    const response = await fetch("/admin/session", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });

    return (await response.json()) as {
      authenticated: boolean;
      authorized: boolean;
    };
  });
}

async function openAdminNavigation(page: Page) {
  const openButton = page.getByRole("button", {
    name: "Open Admin navigation",
  });

  // Decide mobile vs desktop from the viewport, never from an instant
  // isVisible() probe: during a WebKit route transition the mobile Menu
  // button can be momentarily not-yet-visible, and the old probe then
  // fell through to the desktop navigation, which never exists below
  // the lg breakpoint (mobile header is lg:hidden, sidebar is
  // hidden lg:flex), so the test waited out its timeout on a healthy
  // page (run 52737730682). The expect() calls below auto-wait, so a
  // genuinely missing navigation still fails.
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth < 1024) {
    await expect(openButton).toBeVisible();
    await expect(openButton).toHaveAttribute("data-client-ready", "true");
    await expect(openButton).toHaveAttribute("aria-expanded", "false");
    await openButton.click();

    const closeButton = page.getByRole("button", {
      name: "Close Admin navigation",
    });
    await expect(closeButton).toBeVisible();
    await expect(closeButton).toHaveAttribute("aria-expanded", "true");

    const mobileNavigation = page.getByRole("navigation", {
      name: "Mobile Admin navigation",
    });
    await expect(mobileNavigation).toBeVisible();
    return { navigation: mobileNavigation, mobile: true, closeButton };
  }

  const desktopNavigation = page.getByRole("navigation", {
    name: "Admin navigation",
  });
  await expect(desktopNavigation).toBeVisible();
  return { navigation: desktopNavigation, mobile: false, closeButton: null };
}

async function exerciseResponsiveNavigation(page: Page) {
  const state = await openAdminNavigation(page);
  if (!state.mobile || !state.closeButton) return;

  await page.keyboard.press("Escape");
  const reopenedButton = page.getByRole("button", {
    name: "Open Admin navigation",
  });
  await expect(reopenedButton).toBeVisible();
  await expect(reopenedButton).toHaveAttribute("data-client-ready", "true");
  await expect(reopenedButton).toHaveAttribute("aria-expanded", "false");
  await expect(reopenedButton).toBeFocused();
}

test.describe("Control Center authentication", () => {
  test("unauthenticated protected route redirects to the login page", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login(?:\?.*)?$/);
    await expect(page.getByRole("heading", { name: "Lumeo Control Center" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
  });

  test("login form remains usable at a narrow mobile viewport", async ({ page }) => {
    await page.goto("/admin/login");

    await expect(page.getByLabel("Email")).toHaveCSS("font-size", "16px");
    await expect(page.getByLabel("Password")).toHaveCSS("font-size", "16px");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  });

  // Independent authenticated journeys preserve every route and security
  // assertion without giving a slow iPhone WebKit full-site traversal one
  // global 45-second deadline. None of these tests skip browser errors.
  test("login, session persistence and responsive Analytics navigation", async ({ page }) => {
    expect(
      hasAdminCredentials,
      "Disposable local admin credentials are required for the authenticated lifecycle test.",
    ).toBe(true);
    const browserErrors = collectUnexpectedBrowserErrors(page);

    await signIn(page);

    await page.reload();
    await expect(page).toHaveURL(/\/admin$/);

    await exerciseResponsiveNavigation(page);

    const { navigation: overviewNavigation } = await openAdminNavigation(page);
    // Admin D six-section nav: Insights opens Analytics directly.
    await overviewNavigation.getByRole("link", { name: "Insights" }).click();
    await expect(page).toHaveURL(/\/admin\/analytics/);
    await expect(
      page.getByRole("heading", { name: "Analytics", exact: true }),
    ).toBeVisible();

    // vinext may retain a hidden previous route tree during navigation.
    // Scope assertions to the active main content instead of matching hidden
    // framework transition state outside the user-visible page.
    const analyticsMain = page.locator("#main-content");
    const rangeSelect = analyticsMain.getByLabel("Range");
    await expect(rangeSelect).toHaveCount(1);
    const viewportWidth = page.viewportSize()?.width ?? 1280;
    await expect(rangeSelect).toHaveCSS(
      "font-size",
      viewportWidth < 640 ? "16px" : "14px",
    );
    await rangeSelect.selectOption("30d");
    await analyticsMain.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/\/admin\/analytics\?range=30d/);
    await expect(
      page.locator("#main-content").getByText("Selected: Last 30 days"),
    ).toBeVisible();

    const adminOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(adminOverflow).toBe(false);

    await page.reload();
    await expect(page).toHaveURL(/\/admin\/analytics\?range=30d/);

    expect(browserErrors, "Unexpected browser errors during Admin navigation").toEqual([]);
  });

  test("Analytics to Inbox, Errors and Health navigation with private reload", async ({ page }) => {
    expect(
      hasAdminCredentials,
      "Disposable local admin credentials are required for the authenticated lifecycle test.",
    ).toBe(true);
    const browserErrors = collectUnexpectedBrowserErrors(page);

    await signIn(page);
    await page.goto("/admin/analytics?range=30d");
    await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
    const { navigation: analyticsNavigation } = await openAdminNavigation(page);
    await analyticsNavigation.getByRole("link", { name: "Inbox" }).click();
    await expect(page).toHaveURL(/\/admin\/inbox/);
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
    // The heading is server-rendered. Wait for the client Inbox surface to
    // hydrate before reloading so WebKit does not cancel an in-flight module
    // import and report a false application error during the lifecycle test.
    const inboxMain = page.locator("#main-content");
    const hydratedInboxSearch = inboxMain.getByPlaceholder(
      "Search loaded messages...",
    );
    await expect(hydratedInboxSearch).toHaveCount(1);
    await expect(hydratedInboxSearch).toBeVisible();

    const inboxReload = await page.reload();
    await expect(page).toHaveURL(/\/admin\/inbox/);
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
    expect(inboxReload?.headers()["cache-control"]).toContain("no-store");

    const { navigation: inboxNavigation } = await openAdminNavigation(page);
    // Admin D six-section nav: System opens Health, then Errors expands.
    await inboxNavigation.getByRole("link", { name: "System" }).click();
    await expect(page).toHaveURL(/\/admin\/health/);
    const { navigation: systemNavigation } = await openAdminNavigation(page);
    await systemNavigation.getByRole("link", { name: "Errors" }).click();
    await expect(page).toHaveURL(/\/admin\/errors/);
    await expect(page.getByRole("heading", { name: "Errors" })).toBeVisible();
    const firstError = page.locator("details").first();
    await expect(firstError).toBeVisible();
    await firstError.locator("summary").click();
    await expect(firstError.locator("code")).toContainText("<script>not-executed</script>");
    await expect(firstError.locator("code")).not.toContainText("should-not-matter");
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
    ).toBe(false);

    const { navigation: errorsNavigation } = await openAdminNavigation(page);
    await errorsNavigation.getByRole("link", { name: "Health" }).click();
    await expect(page).toHaveURL(/\/admin\/health/);
    await expect(page.getByRole("heading", { name: "Health" })).toBeVisible();
    const healthMain = page.locator("#main-content");
    await expect(
      healthMain.getByText("Supabase database", { exact: true }),
    ).toBeVisible();
    await expect(
      healthMain.getByText("LibreOffice converter", { exact: true }),
    ).toHaveCount(0);

    expect(browserErrors, "Unexpected browser errors during Admin navigation").toEqual([]);
  });

  test("Health to Audit, Administrators and Settings responsive navigation", async ({ page }) => {
    expect(
      hasAdminCredentials,
      "Disposable local admin credentials are required for the authenticated lifecycle test.",
    ).toBe(true);
    const browserErrors = collectUnexpectedBrowserErrors(page);

    await signIn(page);
    await page.goto("/admin/health");
    await expect(page.getByRole("heading", { name: "Health" })).toBeVisible();
    const { navigation: healthNavigation } = await openAdminNavigation(page);
    await healthNavigation.getByRole("link", { name: "Audit Log" }).click();
    await expect(page).toHaveURL(/\/admin\/audit/);
    const auditMain = page.locator("#main-content");
    await expect(auditMain.getByRole("heading", { name: "Audit Log" })).toBeVisible();
    await expect(auditMain.getByLabel("Entity type")).toContainText("error_log");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);

    const { navigation: auditNavigation } = await openAdminNavigation(page);
    await auditNavigation.getByRole("link", { name: "Administrators" }).click();
    await expect(page).toHaveURL(/\/admin\/members/);
    const membersMain = page.locator("#main-content");
    await expect(
      membersMain.getByRole("heading", { name: "Administrators", exact: true }),
    ).toBeVisible();
    const memberFilters = membersMain.locator('form[method="get"]');
    await expect(memberFilters.getByLabel("Search")).toBeVisible();
    await expect(memberFilters.getByLabel("Role")).toBeVisible();
    await expect(memberFilters.getByLabel("Access")).toBeVisible();

    const { navigation: membersNavigation } = await openAdminNavigation(page);
    await membersNavigation.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/admin\/settings/);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    expect(browserErrors, "Unexpected browser errors during Admin navigation").toEqual([]);
  });

  // The previous single 45-second test traversed the entire Admin site and
  // then attempted maintenance, security rejection, logout and browser-back
  // checks in the same global timeout. Preserve every native click, check,
  // security assertion and console check in a separate independent lifecycle.
  test("maintenance confirmation, server rejection, logout and history protection", async ({ page }) => {
    expect(
      hasAdminCredentials,
      "Disposable local admin credentials are required for the authenticated lifecycle test.",
    ).toBe(true);
    const browserErrors = collectUnexpectedBrowserErrors(page);
    await signIn(page);
    await page.goto("/admin/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    const maintenanceForm = page.getByRole("form", {
      name: "Maintenance mode setting",
    });
    const maintenanceToggle = maintenanceForm.getByRole("checkbox", {
      name: "Enabled",
    });
    if (await maintenanceToggle.isChecked()) {
      await maintenanceToggle.uncheck();
      await maintenanceForm
        .getByRole("button", { name: "Save changes" })
        .click();
      await expect(maintenanceToggle).not.toBeChecked();
    }

    await maintenanceToggle.check();
    await maintenanceForm
      .getByRole("button", { name: "Save changes" })
      .click();
    const maintenanceDialog = maintenanceForm.getByRole("alertdialog");
    await expect(maintenanceDialog).toBeVisible();
    await maintenanceDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(maintenanceDialog).toHaveCount(0);

    // Server-side transition checking must also reject an enable submit that
    // lacks the explicit confirmation field (for example, implicit Enter).
    // Use the real form submission path instead of requestSubmit()+immediate
    // reload, which WebKit can abort mid-navigation and report as a browser
    // network error even though the server correctly rejects the transition.
    const implicitSubmitResponse = page.waitForResponse((response) => {
      const request = response.request();
      return (
        request.method() === "POST" &&
        new URL(response.url()).pathname === "/admin/settings"
      );
    });
    await maintenanceForm.evaluate((form: HTMLFormElement) => form.requestSubmit());
    const rejectedEnableResponse = await implicitSubmitResponse;
    expect(rejectedEnableResponse.ok()).toBe(true);

    // This is an intentionally raw requestSubmit() security probe, not a
    // supported user interaction. Its rejected React server action can still
    // be reconciling the RSC tree when WebKit receives the next synthetic
    // click. Isolate the negative-security probe from the real confirmation
    // lifecycle by reopening the route and waiting for hydrated controls.
    // The following checks still exercise the complete real enable/disable
    // experience rather than accepting a missing confirmation dialog.
    await page.reload();
    expect(new URL(page.url()).pathname).toBe("/admin/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    const maintenanceAfterCancel = page
      .getByRole("form", { name: "Maintenance mode setting" })
      .getByRole("checkbox", { name: "Enabled" });
    await expect(maintenanceAfterCancel).not.toBeChecked();

    const maintenanceFormAfterCancel = page.getByRole("form", {
      name: "Maintenance mode setting",
    });
    const maintenanceSaveAfterCancel = maintenanceFormAfterCancel.getByRole(
      "button",
      { name: "Save changes" },
    );
    // The prior rejected server action completes its HTTP response before
    // WebKit has necessarily reconciled/hydrated the updated form. Do not
    // race the confirmation click against that client transition.
    await expect(maintenanceSaveAfterCancel).toHaveAttribute("data-client-ready", "true");
    await expect(maintenanceSaveAfterCancel).toBeEnabled();
    // Keep the real mobile checkbox clear of the sticky Admin header.
    // This verifies pointer hit testing instead of forcing interaction.
    await maintenanceAfterCancel.evaluate((input: HTMLInputElement) => {
      input.scrollIntoView({ block: "center", inline: "nearest" });
    });
    await expect.poll(async () =>
      maintenanceAfterCancel.evaluate((input: HTMLInputElement) => {
        const rect = input.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
        const hit = document.elementFromPoint(x, y);
        return hit === input || (hit !== null && input.contains(hit));
      }),
    ).toBe(true);
    await maintenanceAfterCancel.check();
    await expect(maintenanceAfterCancel).toBeChecked();
    // The first normal click above already verifies pointer confirmation.
    // After the intentionally rejected raw form action, test an independent
    // real keyboard activation so iPhone WebKit cannot lose a second
    // synthetic pointer click while settling its server-action RSC tree.
    // Enter MUST produce the same actual guarded confirmation dialog.
    await maintenanceSaveAfterCancel.press("Enter");
    const reenabledConfirmation = maintenanceFormAfterCancel.getByRole("alertdialog");
    // Assert the actual safety dialog first: if React/server state lost the
    // click, fail at this boundary rather than waiting 90s for an absent button.
    await expect(reenabledConfirmation).toBeVisible();
    await reenabledConfirmation.getByRole("button", { name: "Enable maintenance mode" }).click();
    await expect(page.getByText("Live: site is down for visitors")).toBeVisible();

    const enabledMaintenanceForm = page.getByRole("form", {
      name: "Maintenance mode setting",
    });
    const enabledMaintenanceToggle = enabledMaintenanceForm.getByRole(
      "checkbox",
      { name: "Enabled" },
    );
    await enabledMaintenanceToggle.uncheck();
    await enabledMaintenanceForm
      .getByRole("button", { name: "Save changes" })
      .click();
    await expect(page.getByText("Live: site is down for visitors")).toHaveCount(0);

    const { navigation: settingsNavigation } = await openAdminNavigation(page);
    await settingsNavigation.getByRole("link", { name: "Inbox" }).click();
    await expect(page).toHaveURL(/\/admin\/inbox/);

    await openAdminNavigation(page);
    const protectedOrigin = new URL(page.url()).origin;
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/admin\/login\?message=signed-out$/);
    expect(new URL(page.url()).origin).toBe(protectedOrigin);

    expect(await getAdminSessionState(page)).toEqual({
      authenticated: false,
      authorized: false,
    });

    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/login(?:\?.*)?$/);
    await expect(page.getByRole("heading", { name: "Inbox" })).toHaveCount(0);

    expect(await getAdminSessionState(page)).toEqual({
      authenticated: false,
      authorized: false,
    });

    // Go back through another protected history entry. The BFCache/history
    // guard must again fail closed instead of revealing stale admin UI.
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/login(?:\?.*)?$/);

    // Forward navigation must also remain in signed-out state.
    await page.goForward();
    await expect(page).toHaveURL(/\/admin\/login(?:\?.*)?$/);

    await signIn(page);
    await expect(page).toHaveURL(/\/admin$/);
    const finalNavigation = await openAdminNavigation(page);
    await expect(finalNavigation.navigation).toBeVisible();

    expect(
      browserErrors,
      `Unexpected browser errors:\n${browserErrors.join("\n")}`,
    ).toEqual([]);
  });
});
