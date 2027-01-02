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

// Dependabot alerts #133/#134 (development, high): ws < 8.23.4 DoS via
// WebSocket frame parsing, exact-pinned by miniflare/@cloudflare
// vite-plugin/wrangler. Alert #131 (development, high): js-yaml < 4.3.3
// uncontrolled resource consumption, within @eslint/eslintrc ^4.3.0.
test("ws override and js-yaml stay at patched versions", () => {
  const pkg = readJson("package.json");
  assert.equal(pkg.overrides?.ws, "8.23.4");
  const lock = readJson("package-lock.json");
  // Every installed ws copy must be the patched version, wherever npm
  // dedupes it (the @cloudflare/vite-plugin 1.72 tree dedupes ws to the
  // single root copy; fixed nested paths would false-fail on dedupe).
  const wsCopies = (Object.entries(lock.packages) as [string, { version: string }][]).filter(([path]) =>
    path.endsWith("node_modules/ws"),
  );
  assert.ok(wsCopies.length >= 1, "at least one ws copy installed");
  for (const [path, meta] of wsCopies) {
    assert.equal(meta.version, "8.23.4", path);
  }
  assert.equal(lock.packages["node_modules/js-yaml"].version, "4.3.3");
});

// Dependabot alerts #89/#94/#96/#98/#100 (development, high/medium):
// undici < 7.30.1 exact-pinned by the old miniflare beta under
// @cloudflare/vite-plugin 1.65. Vite-plugin 1.72.4 moves miniflare to a
// release pinning undici 8.13.1 (the version root wrangler/jsdom
// already used), removing the vulnerable 7.x copy entirely.
test("no vulnerable undici copy remains after vite-plugin update", () => {
  const pkg = readJson("package.json");
  assert.equal(pkg.devDependencies["@cloudflare/vite-plugin"], "^1.72.4");
  const lock = readJson("package-lock.json");
  const undiciCopies = (Object.entries(lock.packages) as [string, { version: string }][]).filter(([path]) =>
    path.endsWith("node_modules/undici"),
  );
  assert.ok(undiciCopies.length >= 1, "at least one undici copy installed");
  for (const [path, meta] of undiciCopies) {
    assert.equal(meta.version, "8.13.1", path);
  }
});

// Dependabot alerts #104/#119 (development, medium): minimatch
// 10.2.5 nested under @typescript-eslint/typescript-estree is in the
// vulnerable ranges (>=7.0.0 <11.0.1 and >=7.4.0 <=11.0.7); patched
// 11.0.8; follow-up alerts 136-139 against 11.0.8 patched up to
// 11.0.25, so the pin moves to latest 11.0.33. The override is scoped to typescript-estree only so the
// eslint minimatch 3.1.5 copies are untouched. typescript-estree uses
// the named minimatch() export, retained in v11 (upstream moved to
// ^11.0.1 in typescript-eslint 8.79).
test("typescript-estree minimatch override stays at patched 11.0.33", () => {
  const pkg = readJson("package.json");
  assert.equal(
    pkg.overrides?.["@typescript-eslint/typescript-estree"]?.minimatch,
    "11.0.33",
  );
  const lock = readJson("package-lock.json");
  const nested =
    lock.packages[
      "node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch"
    ];
  assert.equal(nested.version, "11.0.33");
  assert.match(nested.resolved, /minimatch-11\.0\.33\.tgz$/);
  assert.ok(nested.integrity?.startsWith("sha512-"));
  assert.equal(lock.packages["node_modules/minimatch"].version, "3.1.5");
});
