import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Duplicate-locator regression guard (2026-12-29): HEIC Firefox runs
// 52420918943 / 52424103772 and discovery run 52424103838 (admin job)
// failed Playwright strict mode because the upload input transiently
// existed twice in the DOM during hydration (2x #heic-photo-upload,
// 2x #compress-pdf-upload); reruns passed. Upload-input locators in
// these specs must stay scoped to the hydrated input
// (data-upload-client-ready="true") with .first(), and files must be
// set on that same locator -- never re-queried with a bare locator
// that a duplicate transient can break. Readiness timeouts unchanged.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const read = (name: string) => {
  const path = join(root, name);
  assert.ok(existsSync(path), `${name} must exist at repo root`);
  return readFileSync(path, "utf8");
};

const heic = read("e2e/heic-to-jpeg.spec.ts");
const discovery = read("e2e/pdf-tools-discovery.spec.ts");

test("heic upload input is ready-scoped and first, never bare", () => {
  assert.match(
    heic,
    /locator\('#heic-photo-upload\[data-upload-client-ready="true"\]'\)\s*\.first\(\)/,
  );
  // No bare file-input locator outside the explanatory comment.
  const code = heic
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  assert.doesNotMatch(code, /locator\(['"]input\[type="file"\]['"]\)/);
  assert.doesNotMatch(code, /locator\(['"]#heic-photo-upload['"]\)/);
  // Every upload journey goes through the ready helper.
  assert.ok(
    (heic.match(/await readyHeicUploadInput\(/g) ?? []).length >= 7,
    "all heic upload journeys use readyHeicUploadInput",
  );
  // Drop stage is scoped to the hydrated input, first match only.
  assert.match(
    heic,
    /\.l2-upload-stage:has\(#heic-photo-upload\[data-upload-client-ready="true"\]\)/,
  );
  assert.doesNotMatch(code, /locator\(["']\.l2-upload-stage["']\)/);
  // Readiness timeout not weakened.
  assert.match(heic, /timeout: 20_000/);
});

test("compress upload input is ready-scoped and first, never bare", () => {
  assert.match(
    discovery,
    /locator\('#compress-pdf-upload\[data-upload-client-ready="true"\]'\)\s*\.first\(\)/,
  );
  const code = discovery
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  assert.doesNotMatch(code, /locator\(["']#compress-pdf-upload["']\)/);
  // Both compression journeys set files on the ready locator itself.
  assert.equal(
    (discovery.match(/await readyCompressUploadInput\(page\)/g) ?? []).length,
    2,
  );
  assert.equal(
    (discovery.match(/await compressInput\.setInputFiles\(/g) ?? []).length,
    2,
  );
  // Readiness timeout not weakened.
  assert.match(discovery, /timeout: 30_000/);
});
