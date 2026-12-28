import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Issue 702 repeat-proof guard: the closure batch is only evidence if
// it really runs scenarios A-F 10 times per engine with retries
// hard-off, and only if normal pull requests do not pay for it. This
// guard pins the workflow shape so a later edit cannot silently
// weaken the batch (fewer repeats, retries on, an engine dropped) or
// widen its trigger onto everyday Edit PDF changes. It also pins the
// zero-production-hook property: the fault seam state exists only in
// the e2e spec, never in production Edit PDF code.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const read = (name: string) => {
  const path = join(root, name);
  assert.ok(existsSync(path), `${name} must exist at repo root`);
  return readFileSync(path, "utf8");
};

const workflow = read(".github/workflows/edit-702-repeat.yml");
const spec = read("e2e/edit-702-reopen.spec.ts");
const config = read("playwright.vinext.config.ts");

test("repeat batch pins repeat-each 10 and retries 0 exactly once", () => {
  assert.equal(workflow.match(/--repeat-each=10\b/g)?.length, 1);
  assert.equal(workflow.match(/--retries=0\b/g)?.length, 1);
  assert.doesNotMatch(workflow, /--repeat-each=(?!10\b)\d+/);
  assert.doesNotMatch(workflow, /--retries=[1-9]\d*/);
  assert.doesNotMatch(workflow, /--max-failures/);
  assert.match(workflow, /e2e\/edit-702-reopen\.spec\.ts/);
  assert.match(workflow, /--config=playwright\.vinext\.config\.ts/);
  assert.match(workflow, /--workers=1\b/);
});

test("repeat batch covers all three engines without fail-fast", () => {
  for (const project of ["chromium-vinext", "webkit-vinext", "firefox-vinext"]) {
    assert.match(workflow, new RegExp(`project: ${project}\\b`), project);
    assert.match(config, new RegExp(`name: "${project}"`), `${project} in config`);
  }
  assert.match(workflow, /fail-fast: false/);
});

test("trigger stays narrow so normal pull requests do not pay", () => {
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /- "\.github\/workflows\/edit-702-repeat\.yml"/);
  assert.match(workflow, /- "tests\/edit-702-repeat-proof\.test\.ts"/);
  // Everyday Edit PDF paths must not start the 180-execution batch;
  // they keep the single-pass edit-vinext job. Reruns are deliberate:
  // workflow_dispatch on main.
  assert.doesNotMatch(workflow, /components\/pdf\/EditPdfTool\.tsx/);
  assert.doesNotMatch(workflow, /lib\/pdf\/edit\//);
  assert.doesNotMatch(workflow, /-\s+"e2e\/edit-702-reopen\.spec\.ts"/);
});

test("fault seam stays test-only with zero production hook", () => {
  assert.match(spec, /addInitScript/);
  assert.match(spec, /__lumeo702Fault/);
  for (const scenario of ["A", "B", "C", "D", "E", "F"]) {
    assert.match(spec, new RegExp(`test\\("702 ${scenario}:`), `scenario ${scenario}`);
  }
  for (const production of ["components/pdf/EditPdfTool.tsx", "lib/pdf/pdfjs.ts"]) {
    assert.doesNotMatch(
      read(production),
      /__lumeo702Fault/,
      `${production} must not carry the test seam`,
    );
  }
});
