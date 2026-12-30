import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// A1 (Admin Batch A): every mutating admin form must end in visible
// "✓ …" success or "Error: …" feedback. Before A1, lib/admin/form-action.ts
// cast each server action's { ok, message } result to void and every form
// discarded it (silent success/failure, analysis V2 §4/§11 P0).

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

// The 14 FormData server actions whose result was discarded, by page.
const FORM_ACTIONS_BY_PAGE: Record<string, string[]> = {
  "app/admin/(protected)/announcements/page.tsx": [
    "saveAnnouncement",
    "toggleAnnouncement",
    "deleteAnnouncement",
  ],
  "app/admin/(protected)/errors/page.tsx": [
    "acknowledgeErrorLog",
    "markErrorFixDeployed",
    "markErrorGroupFixDeployed",
    "resolveErrorLog",
    "ignoreErrorLog",
    "reopenErrorLog",
  ],
  "app/admin/(protected)/members/page.tsx": ["addAdminMember", "updateAdminMember"],
  "app/admin/(protected)/seo/page.tsx": ["saveSeoSetting", "deleteSeoSetting"],
  "app/admin/(protected)/settings/page.tsx": ["updateSiteSetting", "previewBackupFile", "storeBackupNow", "deleteStoredBackupAction"],
  "app/admin/(protected)/tools/page.tsx": ["updateTool"],
};

test("A1 inventory: exactly the 21 known admin server actions exist", () => {
  const actionFiles = [
    "app/admin/(protected)/announcements/actions.ts",
    "app/admin/(protected)/errors/actions.ts",
    "app/admin/(protected)/inbox/actions.ts",
    "app/admin/(protected)/members/actions.ts",
    "app/admin/(protected)/seo/actions.ts",
    "app/admin/(protected)/settings/actions.ts",
    "app/admin/(protected)/tools/actions.ts",
    "app/admin/login/actions.ts",
  ];
  const exported = actionFiles.flatMap((file) =>
    [...read(file).matchAll(/export async function (\w+)/g)].map((m) => m[1]),
  );
  assert.deepEqual(exported.sort(), [
    "acknowledgeErrorLog",
    "addAdminMember",
    "deleteAnnouncement",
    "deleteFeedbackQuery",
    "deleteSeoSetting",
    "deleteStoredBackupAction",
    "ignoreErrorLog",
    "markErrorFixDeployed",
    "markErrorGroupFixDeployed",
    "previewBackupFile",
    "reopenErrorLog",
    "resolveErrorLog",
    "saveAnnouncement",
    "saveSeoSetting",
    "setFeedbackReadState",
    "signInAdmin",
    "storeBackupNow",
    "toggleAnnouncement",
    "updateAdminMember",
    "updateSiteSetting",
    "updateTool",
  ]);
});

test("A1: no admin form discards its action result through a void cast", () => {
  const helper = read("lib/admin/form-action.ts");
  assert.doesNotMatch(helper, /asAdminFormAction/);
  assert.doesNotMatch(helper, /Promise<void>/);
  // Errors lifecycle actions return ActionState | undefined (CI TS2322
  // 2026-12-20); the shared type must admit it so undefined normalises
  // to a visible error instead of breaking the build.
  assert.match(helper, /Promise<AdminActionState \| undefined>/);
  for (const page of Object.keys(FORM_ACTIONS_BY_PAGE)) {
    assert.doesNotMatch(read(page), /asAdminFormAction/, page);
  }
});

test("A1: every FormData action is submitted through AdminActionForm", () => {
  for (const [page, actions] of Object.entries(FORM_ACTIONS_BY_PAGE)) {
    const source = read(page);
    assert.match(source, /AdminActionForm/, page);
    for (const action of actions) {
      assert.match(
        source,
        new RegExp(`<AdminActionForm[^>]*action=\\{${action}\\}`),
        `${page}: ${action} must go through AdminActionForm`,
      );
    }
  }
});

test("A1: feedback provider wraps protected admin and announces accessibly", () => {
  const layout = read("app/admin/(protected)/layout.tsx");
  assert.match(layout, /AdminFeedbackProvider/);

  const feedback = read("components/admin/AdminFeedback.tsx");
  assert.match(feedback, /aria-live="polite"/);
  assert.match(feedback, /role="alert"/);
  assert.match(feedback, /aria-label="Dismiss message"/);
});

test("A1: wrapper shows feedback before returning, so row deletion cannot lose it", () => {
  const form = read("components/admin/AdminActionForm.tsx");
  assert.match(form, /useActionState/);
  const showAt = form.indexOf("showFeedback(");
  const returnAt = form.indexOf("return result", showAt);
  assert.ok(showAt >= 0 && returnAt > showAt, "showFeedback must run before the action state returns");
  // Session-expiry redirects from requireAdmin must not be swallowed as errors.
  assert.match(form, /isNextRedirectError/);
});

test("A1: detached Tools row form still reports pending on its external button", () => {
  const button = read("components/admin/AdminSubmitButton.tsx");
  assert.match(button, /useFormStatus/);
  assert.match(button, /pendingFormIds/);
});

test("A1: inbox and login already surface feedback and stay untouched", () => {
  assert.match(read("components/admin/InboxClient.tsx"), /aria-live="polite"/);
  assert.match(read("app/admin/login/actions.ts"), /redirect\("\/admin\/login\?error=/);
});

test("A1: feedback formatting and result normalisation", async () => {
  const mod = (await import("../lib/admin/form-action.ts")) as Record<string, unknown>;
  const format = mod.formatAdminFeedback as (s: { ok: boolean; message: string }) => string;
  const normalize = mod.normalizeAdminActionResult as (r: unknown) => { ok: boolean; message: string };
  const isRedirect = mod.isNextRedirectError as (e: unknown) => boolean;
  assert.equal(typeof format, "function");
  assert.equal(typeof normalize, "function");
  assert.equal(typeof isRedirect, "function");

  assert.equal(format({ ok: true, message: "Announcement saved." }), "✓ Announcement saved.");
  assert.equal(format({ ok: false, message: "Tool could not be updated." }), "Error: Tool could not be updated.");
  assert.equal(format({ ok: true, message: "" }), "✓ Saved.");
  assert.equal(format({ ok: false, message: "  " }), "Error: Something went wrong. Try again.");

  // The original bug class: a void/undefined result must become a visible
  // error, never silent success.
  assert.equal(normalize(undefined).ok, false);
  assert.equal(normalize(null).ok, false);
  assert.equal(normalize({}).ok, false);
  assert.deepEqual(normalize({ ok: true, message: "Setting saved." }), {
    ok: true,
    message: "Setting saved.",
  });

  assert.equal(isRedirect(Object.assign(new Error("x"), { digest: "NEXT_REDIRECT;replace;/admin/login;307;" })), true);
  assert.equal(isRedirect(new Error("boom")), false);
  assert.equal(isRedirect(null), false);
});
