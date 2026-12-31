#!/usr/bin/env node
/**
 * Lumeo third-party licence census generator (report-only first slice).
 *
 * Reads ONLY package-lock.json, config/notices-non-npm.json and
 * licence/notice files under node_modules/. It never imports, requires
 * or executes package code, and makes no network calls.
 *
 * Modes:
 *   node scripts/generate-notices.mjs --report-only [root] [outDir]
 *     Always writes a census report (census.json, census.md,
 *     notices-draft-incomplete.txt) when the lockfile is readable,
 *     listing every blocker. Exits 0 even with blockers so CI can
 *     upload the report without blocking unrelated work. The draft
 *     is headed INCOMPLETE and must never be shipped publicly.
 *   node scripts/generate-notices.mjs [root] [outDir]
 *     Enforcing / fail-closed: writes NOTHING and exits 1 if any
 *     blocker exists (missing licence field/file, oversize licence
 *     file, unreviewed copyleft/special licence, incomplete
 *     non-npm config).
 *
 * Both modes refuse an output directory under public/: licence
 * notices are incomplete/pending, and nothing in this slice may
 * publish a THIRD_PARTY_NOTICES claim. A future reviewed PR that
 * completes the notices must remove that guard deliberately.
 * Unreadable lockfile / bad usage exits 2 in both modes.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const reportOnly = args.includes("--report-only");
const positional = args.filter((a) => a !== "--report-only");
if (positional.length > 2 || args.some((a) => a.startsWith("--") && a !== "--report-only")) {
  console.error("usage: generate-notices.mjs [--report-only] [repoRoot] [outDir]");
  process.exit(2);
}
const root = resolve(positional[0] ?? ".");
const outDir = resolve(positional[1] ?? join(root, "artifacts/notices"));
if (outDir.split(sep).includes("public")) {
  console.error("generate-notices: refusing public/ output; notices are incomplete/pending, not shipped");
  process.exit(2);
}

// Reviewed copyleft / special-licence handling. Adding a package here
// is a reviewed decision recording the election/duty, never automatic.
// Deliberately NOT reviewed yet (must surface as blockers, never be
// silently included or excluded): @resvg/resvg-wasm, @vercel/og,
// satori, lightningcss (all MPL-2.0, prod-flagged at census time).
const REVIEWED = new Map([
  ["libheif-js", "LGPL-3.0: licence text reproduced verbatim; corresponding-source URL must be completed in non-npm config or generation stays blocked."],
  ["jszip", "Dual licence (MIT OR GPL-3.0-or-later): MIT elected."],
  ["dompurify", "Dual licence (MPL-2.0 OR Apache-2.0): Apache-2.0 elected."],
  ["rgbcolor", "MIT OR SEE LICENSE IN FEEL-FREE.md: MIT elected; FEEL-FREE.md reproduced if present."],
  ["caniuse-lite", "CC-BY-4.0: attribution reproduced."],
]);
const SPECIAL = /(GPL|AGPL|LGPL|MPL|CC-BY|FEEL-FREE)/;

// Optional platform binaries. Exclusion is recorded with its reason and
// remains pending bundle-marker proof; it is not a finding that the
// code is absent from any bundle. lightningcss itself (no platform
// suffix) is NOT excluded and stays an unreviewed MPL blocker.
const platformReason = "optional platform binary; exclusion pending bundle-marker proof, not a distribution finding";
const isPlatformBinary = (name) => name.startsWith("@img/sharp-") || name.startsWith("lightningcss-");

// NOTICES-A2: the same recorded-reason class, generalised deterministically
// from lockfile metadata instead of name prefixes. An entry the lockfile
// marks optional AND constrains by os and/or cpu is a platform binary
// (e.g. other-platform @esbuild/@next/swc/@rolldown/@cloudflare/workerd
// variants): excluded with the reason below whether or not it happens to
// be installed on this runner, so the census is machine-independent.
// Optional entries with no os/cpu constraint are NOT excluded by this
// rule, and it is applied only after the missing-licence and unreviewed
// special-licence checks, so it can never swallow an MPL blocker.
const optionalPlatformReason = "optional platform-constrained binary (os/cpu in lockfile); exclusion pending bundle-marker proof, not a distribution finding";
const hasPlatformConstraint = (value) =>
  (Array.isArray(value) && value.length > 0) || (typeof value === "string" && value.length > 0);
const isOptionalPlatformBinary = (meta) =>
  meta.optional === true && (hasPlatformConstraint(meta.os) || hasPlatformConstraint(meta.cpu));

let lock;
try {
  lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
} catch (error) {
  console.error(`generate-notices: cannot read package-lock.json under ${root}: ${error.message}`);
  process.exit(2);
}
const packages = lock.packages ?? {};
const blockers = [];
const included = [];
const excluded = [];

// Non-npm config: verified fields only in this slice. Any pending item
// is a blocker, so enforcing mode cannot pass on a skeleton.
const cfgPath = join(root, "config/notices-non-npm.json");
let cfg = null;
if (!existsSync(cfgPath)) {
  blockers.push({ kind: "non-npm-config-missing", detail: "config/notices-non-npm.json missing (office runtime, zetajs, fonts, libheif source)" });
} else {
  try {
    cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  } catch (error) {
    console.error(`generate-notices: cannot parse ${cfgPath}: ${error.message}`);
    process.exit(2);
  }
  for (const item of cfg.pending ?? []) {
    blockers.push({ kind: "non-npm-pending", detail: String(item) });
  }
  if (cfg.status !== "complete") {
    blockers.push({ kind: "non-npm-incomplete", detail: `config status is ${JSON.stringify(cfg.status ?? null)}, not "complete"` });
  }
  if (!cfg.verified?.officeReleaseId) {
    blockers.push({ kind: "non-npm-incomplete", detail: "verified.officeReleaseId missing" });
  }
}

const LICENCE_FILE = /^(licen[cs]e|notice|copying|feel-free)([._-].*)?$/i;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const rootReal = existsSync(root) ? realpathSync(root) : root;

// Licence/notice files at package root plus one level down (nested
// texts such as pdfjs-dist standard_fonts/cmaps/iccs/wasm and
// libheif-js libheif-wasm). Plain file reads only; symlinks escaping
// the repo root are refused. A licence file over MAX_FILE_BYTES is
// never silently skipped (that could omit a nested text while another
// licence file exists): it is reported as oversize and the caller
// records a blocker instead of including the package.
function licenceFiles(dir) {
  const found = [];
  const oversize = [];
  const scan = (absDir, relPrefix) => {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const abs = join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (relPrefix === "" && entry.name !== "node_modules") scan(abs, `${entry.name}/`);
      } else if (LICENCE_FILE.test(entry.name)) {
        const size = statSync(abs).size;
        if (size > MAX_FILE_BYTES) { oversize.push({ file: relPrefix + entry.name, size }); continue; }
        if (!realpathSync(abs).startsWith(rootReal + sep)) continue;
        found.push({ file: relPrefix + entry.name, text: readFileSync(abs, "utf8").trim() });
      }
    }
  };
  scan(dir, "");
  return {
    texts: found.sort((a, b) => a.file.localeCompare(b.file)),
    oversize: oversize.sort((a, b) => a.file.localeCompare(b.file)),
  };
}

const histogram = {};
for (const [path, meta] of Object.entries(packages)) {
  if (!path.startsWith("node_modules/")) continue;
  const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  const entry = { name, version: meta.version ?? null, path, license: meta.license ?? null };
  if (meta.license) histogram[meta.license] = (histogram[meta.license] ?? 0) + 1;
  // dev / devOptional exclusions are recorded per entry with a reason,
  // never assumed silently from the flag.
  if (meta.dev) { excluded.push({ ...entry, reason: "dev: lockfile dev flag (build/dev tooling, not distributed)" }); continue; }
  if (meta.devOptional) { excluded.push({ ...entry, reason: "devOptional: lockfile devOptional flag (build/dev tooling, not distributed)" }); continue; }
  if (isPlatformBinary(name)) { excluded.push({ ...entry, reason: platformReason }); continue; }
  if (!meta.license) { blockers.push({ kind: "missing-licence-field", ...entry }); continue; }
  if (SPECIAL.test(meta.license) && !REVIEWED.has(name)) {
    blockers.push({ kind: "unreviewed-special-licence", ...entry, detail: "needs a reviewed include-with-text or exclude-with-bundle-proof decision" });
    continue;
  }
  if (isOptionalPlatformBinary(meta)) { excluded.push({ ...entry, reason: optionalPlatformReason }); continue; }
  const dir = join(root, path);
  if (!existsSync(dir)) { blockers.push({ kind: "not-installed", ...entry, detail: "run npm ci first" }); continue; }
  const { texts, oversize } = licenceFiles(dir);
  if (oversize.length > 0) {
    blockers.push({ kind: "licence-file-oversize", ...entry,
      detail: `licence file(s) exceed ${MAX_FILE_BYTES} bytes and were not read: ${oversize.map((o) => `${o.file} (${o.size} bytes)`).join(", ")}; package not included until reviewed` });
    continue;
  }
  if (texts.length === 0) { blockers.push({ kind: "no-licence-file", ...entry }); continue; }
  included.push({ ...entry, integrity: meta.integrity ?? null, licenceFiles: texts.map((t) => t.file), texts });
}

const byName = (a, b) => a.name.localeCompare(b.name) || String(a.version).localeCompare(String(b.version));
included.sort(byName); excluded.sort(byName);
blockers.sort((a, b) => a.kind.localeCompare(b.kind) || String(a.name ?? "").localeCompare(String(b.name ?? "")));

if (!reportOnly && blockers.length > 0) {
  console.error(`generate-notices: FAIL-CLOSED, nothing written (${blockers.length} blocker(s)):`);
  for (const b of blockers) console.error(`  - ${b.kind}: ${b.name ? `${b.name}@${b.version} ${b.license ?? ""}` : b.detail}`);
  process.exit(1);
}

const status = blockers.length === 0 ? "complete" : "incomplete-pending";
const census = {
  status,
  reportOnly,
  note: "Licence notices remain incomplete/pending. This census is an internal CI artifact, not a public notices file and not a compliance claim.",
  counts: { lockfileEntries: included.length + excluded.length + blockers.filter((b) => b.name).length, included: included.length, excluded: excluded.length, blockers: blockers.length },
  licenceHistogram: histogram,
  blockers,
  excluded,
  included: included.map(({ texts, ...rest }) => rest),
  nonNpmVerified: cfg?.verified ?? null,
};

const lines = [
  "INCOMPLETE DRAFT — DO NOT SHIP — licence notices remain incomplete/pending.",
  `Status: ${status}; included=${included.length} excluded=${excluded.length} blockers=${blockers.length}`,
  "",
  "BLOCKERS (each needs a reviewed decision; none silently included/excluded)",
  ...blockers.map((b) => `- ${b.kind}: ${b.name ? `${b.name}@${b.version} ${b.license ?? ""}` : b.detail}`),
  "",
  "EXCLUDED (recorded with reason)",
  ...excluded.map((e) => `- ${e.name}@${e.version} — ${e.reason}`),
  "",
  "INCLUDED NPM COMPONENTS (verbatim licence/notice files as installed)",
];
for (const p of included) {
  lines.push("", `${p.name}@${p.version} — ${p.license}`);
  if (REVIEWED.has(p.name)) lines.push(REVIEWED.get(p.name));
  for (const t of p.texts) lines.push(`--- ${t.file} (verbatim) ---`, t.text);
}
const draft = lines.join("\n") + "\n";
if (/\[(EXTRACT|VERIFY|CONFIRM|GENERATOR)/.test(draft)) {
  console.error("generate-notices: placeholder leaked into output, nothing written");
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "census.json"), JSON.stringify(census, null, 2) + "\n");
writeFileSync(join(outDir, "notices-draft-incomplete.txt"), draft);
writeFileSync(join(outDir, "census.md"), [
  "## Licence notices census (report-only, incomplete/pending)",
  "",
  `Included ${included.length} · excluded ${excluded.length} (each with recorded reason) · **blockers ${blockers.length}**.`,
  "Not shipped publicly; no compliance claim. Full detail in the `notices-census` artifact.",
  "",
  ...blockers.map((b) => `- ${b.kind}: ${b.name ? `\`${b.name}@${b.version}\` ${b.license ?? ""}` : b.detail}`),
  "",
].join("\n"));
console.log(`generate-notices: status=${status} included=${included.length} excluded=${excluded.length} blockers=${blockers.length} out=${outDir}`);
