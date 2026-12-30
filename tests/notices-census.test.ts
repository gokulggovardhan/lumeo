import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

/**
 * Guard for the report-only licence census slice. Licence notices are
 * incomplete/pending: this pins that the census can never block
 * unrelated PRs, never ship a public notices claim, fails closed in
 * enforcing mode, and reports unreviewed copyleft as blockers instead
 * of silently including or excluding it.
 */
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const generator = read("scripts/generate-notices.mjs");
const workflow = read(".github/workflows/lumeo-ci.yml");
const config = JSON.parse(read("config/notices-non-npm.json"));
const office = JSON.parse(read("config/office-runtime-release.json"));

test("census is report-only and non-blocking in CI, artifact-only", () => {
  assert.match(workflow, /generate-notices\.mjs --report-only/);
  const censusStep = workflow.slice(workflow.indexOf("Licence notices census"));
  assert.match(censusStep.slice(0, 600), /continue-on-error: true/);
  assert.match(workflow, /name: notices-census/);
  assert.match(workflow, /path: artifacts\/notices/);
  assert.match(workflow, /retention-days: 14/);
  // Upload must run even if an earlier validate step failed.
  const uploadStep = workflow.slice(workflow.indexOf("Upload licence notices census"));
  assert.match(uploadStep.slice(0, 400), /if: always\(\)/);
  assert.match(uploadStep.slice(0, 400), /continue-on-error: true/);
});

test("nothing public is shipped and package code is never executed", () => {
  assert.doesNotMatch(workflow, /public\/THIRD_PARTY_NOTICES/);
  assert.match(generator, /refusing public\/ output/);
  assert.match(generator, /notices-draft-incomplete\.txt/);
  assert.doesNotMatch(generator, /child_process|execSync|spawn|eval\(|import\(/);
  assert.equal(config.status, "incomplete-pending-verification");
  assert.ok(config.pending.length > 0, "pending items keep enforcing mode blocked");
  assert.equal(config.verified.officeReleaseId, office.releaseId);
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "lumeo-notices-"));
  const pkg = (path: string, files: Record<string, string>) => {
    mkdirSync(join(root, path), { recursive: true });
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, path, file, ".."), { recursive: true });
      writeFileSync(join(root, path, file), text);
    }
  };
  pkg("node_modules/mit-pkg", { LICENSE: "MIT text", "standard_fonts/LICENSE_FOXIT": "nested text" });
  for (const name of ["@resvg/resvg-wasm", "@vercel/og", "satori", "lightningcss"]) {
    pkg(`node_modules/${name}`, { LICENSE: "MPL text" });
  }
  mkdirSync(join(root, "config"), { recursive: true });
  writeFileSync(join(root, "config/notices-non-npm.json"), JSON.stringify(config));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({
    packages: {
      "": { name: "fixture" },
      "node_modules/mit-pkg": { version: "1.0.0", license: "MIT" },
      "node_modules/@resvg/resvg-wasm": { version: "2.4.1", license: "MPL-2.0" },
      "node_modules/@vercel/og": { version: "1.0.3", license: "MPL-2.0" },
      "node_modules/satori": { version: "0.33.5", license: "MPL-2.0" },
      "node_modules/lightningcss": { version: "1.33.0", license: "MPL-2.0" },
      "node_modules/dev-pkg": { version: "1.0.0", license: "MIT", dev: true },
      "node_modules/dev-opt-pkg": { version: "1.0.0", license: "MIT", devOptional: true },
    },
  }));
  return root;
}

function run(root: string, out: string, reportOnly: boolean) {
  const script = new URL("../scripts/generate-notices.mjs", import.meta.url).pathname;
  try {
    const stdout = execFileSync(process.execPath,
      [script, ...(reportOnly ? ["--report-only"] : []), root, out], { encoding: "utf8" });
    return { code: 0, stdout };
  } catch (error) {
    const e = error as { status?: number; stdout?: unknown; stderr?: unknown };
    return { code: e.status ?? 1, stdout: String(e.stdout ?? "") + String(e.stderr ?? "") };
  }
}

test("report-only records the 4 MPL blockers and dev exclusions with reasons", () => {
  const root = fixture();
  const out = join(root, "artifacts/notices");
  assert.equal(run(root, out, true).code, 0);
  type Entry = { name: string; reason?: string; licenceFiles?: string[] };
  const census = JSON.parse(readFileSync(join(out, "census.json"), "utf8")) as {
    status: string; blockers: { kind: string; name: string }[];
    included: Entry[]; excluded: Entry[];
  };
  assert.equal(census.status, "incomplete-pending");
  // Exactly 11: 4 MPL + 6 non-npm pending + 1 config-status blocker.
  assert.equal(census.blockers.length, 11);
  const blocked = census.blockers.filter((b) => b.kind === "unreviewed-special-licence")
    .map((b) => b.name).sort();
  assert.deepEqual(blocked, ["@resvg/resvg-wasm", "@vercel/og", "lightningcss", "satori"]);
  for (const name of blocked) {
    assert.ok(!census.included.some((p) => p.name === name), `${name} not silently included`);
    assert.ok(!census.excluded.some((p) => p.name === name), `${name} not silently excluded`);
  }
  const dev = census.excluded.find((p) => p.name === "dev-pkg");
  const devOpt = census.excluded.find((p) => p.name === "dev-opt-pkg");
  assert.match(dev?.reason ?? "", /^dev:/);
  assert.match(devOpt?.reason ?? "", /^devOptional:/);
  const mit = census.included.find((p) => p.name === "mit-pkg");
  assert.deepEqual(mit?.licenceFiles, ["LICENSE", "standard_fonts/LICENSE_FOXIT"]);
  assert.match(readFileSync(join(out, "notices-draft-incomplete.txt"), "utf8"), /DO NOT SHIP/);
});

test("enforcing mode fails closed and writes nothing; public output refused", () => {
  const root = fixture();
  const out = join(root, "artifacts/notices");
  const result = run(root, out, false);
  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /FAIL-CLOSED, nothing written/);
  assert.equal(existsSync(out), false);
  assert.notEqual(run(root, join(root, "public"), true).code, 0);
});

test("oversize licence file is a blocker, never a silent skip", () => {
  // Regression: licence files over the size cap used to be skipped
  // silently, which could omit a nested text while another licence
  // file existed and the package was still included.
  assert.doesNotMatch(generator, /size > MAX_FILE_BYTES\) continue/);
  const root = fixture();
  mkdirSync(join(root, "node_modules/big-pkg/standard_fonts"), { recursive: true });
  writeFileSync(join(root, "node_modules/big-pkg/LICENSE"), "MIT text");
  writeFileSync(join(root, "node_modules/big-pkg/standard_fonts/LICENSE_BIG"),
    "x".repeat(2 * 1024 * 1024 + 1));
  const lockPath = join(root, "package-lock.json");
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.packages["node_modules/big-pkg"] = { version: "1.0.0", license: "MIT" };
  writeFileSync(lockPath, JSON.stringify(lock));

  const out = join(root, "artifacts/notices");
  assert.equal(run(root, out, true).code, 0);
  const census = JSON.parse(readFileSync(join(out, "census.json"), "utf8")) as {
    blockers: { kind: string; name: string; detail?: string }[];
    included: { name: string }[]; excluded: { name: string }[];
  };
  // The usual 11 blockers plus exactly one oversize blocker.
  assert.equal(census.blockers.length, 12);
  const oversize = census.blockers.filter((b) => b.kind === "licence-file-oversize");
  assert.equal(oversize.length, 1);
  assert.equal(oversize[0].name, "big-pkg");
  assert.match(oversize[0].detail ?? "", /standard_fonts\/LICENSE_BIG \(2097153 bytes\)/);
  assert.ok(!census.included.some((p) => p.name === "big-pkg"),
    "big-pkg not included on its small licence file alone");
  assert.ok(!census.excluded.some((p) => p.name === "big-pkg"),
    "big-pkg not silently excluded");

  // Enforcing mode fails closed, writes nothing, names the blocker.
  const enforcingOut = join(root, "artifacts/enforcing");
  const result = run(root, enforcingOut, false);
  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /FAIL-CLOSED, nothing written/);
  assert.match(result.stdout, /licence-file-oversize: big-pkg@1\.0\.0/);
  assert.equal(existsSync(enforcingOut), false);
});

test("optional os/cpu platform binaries are excluded with recorded reason, deterministically", () => {
  // NOTICES-A2: lockfile optional + (os or cpu) entries are other-platform
  // native binaries. They are excluded with a recorded reason pending
  // bundle-marker proof, installed or not, so the census does not depend
  // on the runner. Optional entries without os/cpu, non-optional entries
  // and unreviewed MPL entries stay blockers exactly as before.
  const root = fixture();
  // Installed optional+cpu variant: excluded, not included (deterministic).
  mkdirSync(join(root, "node_modules/opt-cpu-present"), { recursive: true });
  writeFileSync(join(root, "node_modules/opt-cpu-present/LICENSE"), "MIT text");
  // Installed optional+os MPL entry: the rule must not swallow it.
  mkdirSync(join(root, "node_modules/mpl-opt-os"), { recursive: true });
  writeFileSync(join(root, "node_modules/mpl-opt-os/LICENSE"), "MPL text");
  const lockPath = join(root, "package-lock.json");
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.packages["node_modules/opt-os-absent"] =
    { version: "1.0.0", license: "MIT", optional: true, os: ["darwin"], cpu: ["arm64"] };
  lock.packages["node_modules/opt-cpu-present"] =
    { version: "1.0.0", license: "MIT", optional: true, cpu: ["x64"] };
  lock.packages["node_modules/opt-no-os-absent"] =
    { version: "1.0.0", license: "MIT", optional: true };
  lock.packages["node_modules/plain-absent"] =
    { version: "1.0.0", license: "MIT", os: ["linux"] };
  lock.packages["node_modules/mpl-opt-os"] =
    { version: "1.0.0", license: "MPL-2.0", optional: true, os: ["linux"] };
  writeFileSync(lockPath, JSON.stringify(lock));

  const out = join(root, "artifacts/notices");
  assert.equal(run(root, out, true).code, 0);
  const census = JSON.parse(readFileSync(join(out, "census.json"), "utf8")) as {
    blockers: { kind: string; name: string }[];
    included: { name: string }[]; excluded: { name: string; reason?: string }[];
  };
  // Fixture baseline 11 + opt-no-os-absent + plain-absent + mpl-opt-os.
  assert.equal(census.blockers.length, 14);
  for (const name of ["opt-os-absent", "opt-cpu-present"]) {
    const entry = census.excluded.find((p) => p.name === name);
    assert.match(entry?.reason ?? "",
      /^optional platform-constrained binary \(os\/cpu in lockfile\); exclusion pending bundle-marker proof, not a distribution finding$/,
      `${name} excluded with recorded reason`);
    assert.ok(!census.included.some((p) => p.name === name), `${name} not included`);
    assert.ok(!census.blockers.some((b) => b.name === name), `${name} not a blocker`);
  }
  const notInstalled = census.blockers.filter((b) => b.kind === "not-installed")
    .map((b) => b.name).sort();
  assert.deepEqual(notInstalled, ["opt-no-os-absent", "plain-absent"]);
  const unreviewed = census.blockers.filter((b) => b.kind === "unreviewed-special-licence")
    .map((b) => b.name).sort();
  assert.deepEqual(unreviewed,
    ["@resvg/resvg-wasm", "@vercel/og", "lightningcss", "mpl-opt-os", "satori"]);
  assert.ok(!census.excluded.some((p) => p.name === "mpl-opt-os"),
    "mpl-opt-os not silently excluded");
});
