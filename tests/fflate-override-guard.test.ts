import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function readJson(path: string) {
  return JSON.parse(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
  );
}

// Dependabot alert #102 (runtime, medium): satori pins fflate 0.7.3,
// whose unzipSync can loop forever on malformed ZIP64 archives; patched
// in 0.7.5. The override is scoped to satori only so the top-level
// fflate 0.8.3 (jspdf/fontkit) is untouched.
test("satori fflate override stays at the patched 0.7.5", () => {
  const pkg = readJson("package.json");
  assert.equal(pkg.overrides?.satori?.fflate, "0.7.5");
  const lock = readJson("package-lock.json");
  const nested = lock.packages["node_modules/satori/node_modules/fflate"];
  assert.equal(nested.version, "0.7.5");
  assert.match(nested.resolved, /fflate-0\.7\.5\.tgz$/);
  assert.ok(nested.integrity?.startsWith("sha512-"));
});
