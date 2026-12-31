import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

// Regression guard for the recurring Admin auth WebKit flake
// (run 52737730682 and earlier): openAdminNavigation must branch on the
// viewport breakpoint, not an instant isVisible() probe that can read
// false mid-transition on mobile and then wait forever for the desktop
// navigation that never renders below lg. The only tolerated browser
// errors are the two exact local-origin RSC abort signatures; every
// other page/console error must stay fatal.
test("admin-auth navigation branches on viewport, not a visibility probe", () => {
  const spec = read("e2e/admin-auth.spec.ts");
  assert.match(spec, /page\.viewportSize\(\)\?\.width/);
  assert.match(spec, /viewportWidth < 1024/);
  assert.doesNotMatch(spec, /openButton\.isVisible\(\)/);
  // Mobile and desktop navigation are still asserted visible (auto-wait).
  assert.match(spec, /await expect\(openButton\)\.toBeVisible\(\)/);
  assert.match(spec, /await expect\(desktopNavigation\)\.toBeVisible\(\)/);
  assert.match(spec, /await expect\(mobileNavigation\)\.toBeVisible\(\)/);
});

test("admin-auth tolerates only exact local RSC abort signatures", () => {
  const spec = read("e2e/admin-auth.spec.ts");
  assert.match(
    spec,
    /\[vinext\] RSC prefetch setup error: TypeError: Importing a module script failed/,
  );
  // Scoped to the local CI origins only.
  assert.match(spec, /127\\\.0\\\.0\\\.1:\(\?:3000\|8787\)/);
  // No blanket suppression: unexpected errors are still collected and
  // every journey still asserts the collection is empty.
  assert.match(spec, /errors\.push\(`console\.error: \$\{text\}`\)/);
  assert.match(spec, /errors\.push\(`pageerror: \$\{message\}`\)/);
  assert.ok(
    (spec.match(/Unexpected browser errors/g) ?? []).length >= 4,
    "browser-error assertions must remain on the authenticated journeys",
  );
});
