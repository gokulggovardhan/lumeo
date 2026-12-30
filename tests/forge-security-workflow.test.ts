import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Forge Security report-only pilot guard (2026-12-29): the workflow is
// only safe to run unattended while it stays pinned, read-only and
// report-only. This guard pins the tool versions, triggers, permissions
// and artifact shape so a later edit cannot silently float a version,
// widen access, start gating merges, or reach production systems.
// Gating proven critical/high findings is a separate owner-approved
// policy step after false-positive tuning.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const read = (name: string) => {
  const path = join(root, name);
  assert.ok(existsSync(path), `${name} must exist at repo root`);
  return readFileSync(path, "utf8");
};

const workflow = read(".github/workflows/forge-security.yml");

test("triggers stay bounded: PR paths, weekly, manual", () => {
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /- cron: "0 2 \* \* 1"/);
  for (const path of [
    "app/**",
    "lib/**",
    "worker/**",
    "components/**",
    "scripts/**",
    "package.json",
    "package-lock.json",
    ".github/workflows/forge-security.yml",
    "tests/forge-security-workflow.test.ts",
    ".trivyignore.yaml",
    "docs/FORGE_SECURITY_TUNING.md",
  ]) {
    assert.ok(workflow.includes(`- "${path}"`), `PR path ${path}`);
  }
  // No push trigger: merges do not pay for a second scan; the weekly
  // run covers main.
  assert.doesNotMatch(workflow, /^\s+push:/m);
});

test("permissions are read-only contents and nothing else", () => {
  assert.match(workflow, /permissions:\n\s+contents: read/);
  assert.doesNotMatch(workflow, /:\s*write\b/);
  assert.doesNotMatch(workflow, /persist-credentials: true/);
});

test("tool versions are pinned exactly, never floating", () => {
  assert.match(workflow, /semgrep==1\.190\.0/);
  assert.match(workflow, /test "\$version" = "1\.190\.0"/);
  assert.match(workflow, /releases\/download\/v0\.77\.0\/trivy_0\.77\.0_Linux-64bit\.tar\.gz/);
  assert.match(workflow, /test "\$version" = "Version: 0\.77\.0"/);
  // Trivy tarball is checksum-verified before extraction.
  assert.match(
    workflow,
    /c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 {2}trivy\.tar\.gz/,
  );
  assert.match(workflow, /sha256sum --check --strict/);
  assert.doesNotMatch(workflow, /semgrep==latest|releases\/latest/);
});

test("scans are report-only and cannot fail a job", () => {
  // Every scan/SBOM step is continue-on-error and exits 0; Trivy also
  // carries --exit-code 0 so findings alone never fail it.
  assert.equal(workflow.match(/continue-on-error: true/g)?.length, 3);
  assert.equal(workflow.match(/--exit-code 0/g)?.length, 2);
  assert.doesNotMatch(workflow, /--exit-code [1-9]/);
  assert.doesNotMatch(workflow, /--error\b/);
});

test("scan scope and report artifacts stay as designed", () => {
  assert.match(workflow, /--config p\/typescript/);
  assert.match(workflow, /--config p\/react/);
  assert.match(workflow, /--config p\/owasp-top-ten/);
  assert.match(workflow, /--scanners vuln,secret,misconfig/);
  assert.match(workflow, /--severity CRITICAL,HIGH/);
  assert.match(workflow, /--format cyclonedx/);
  assert.match(workflow, /security-reports\/sbom\.cyclonedx\.json/);
  assert.match(workflow, /security-reports\/semgrep\.json/);
  assert.match(workflow, /security-reports\/trivy\.json/);
  assert.equal(workflow.match(/retention-days: 14/g)?.length, 2);
  // Matched credential material is scrubbed before artifact upload.
  assert.match(workflow, /finding\.pop\("Match", None\)/);
});

test("no production access, credentials, or extra scanners", () => {
  assert.doesNotMatch(workflow, /secrets\./);
  assert.doesNotMatch(workflow, /wrangler/i);
  assert.doesNotMatch(workflow, /cloudflare/i);
  assert.doesNotMatch(workflow, /\bdeploy/i);
  assert.doesNotMatch(workflow, /\bKV\b/);
  assert.doesNotMatch(workflow, /strix/i);
});

test("summaries list findings and scan errors, not counts only", () => {
  // Tuning 2026-12-30: a count alone hid the Semgrep PartialParsing
  // coverage gap on EditPdfTool.tsx. Every finding/error is listed by
  // rule and path in the step summary, and scan errors warn visibly.
  assert.match(workflow, /scan error \[/);
  assert.match(workflow, /::warning::Semgrep reported scan errors/);
  assert.match(workflow, /VulnerabilityID/);
  assert.match(workflow, /suppressed by \.trivyignore\.yaml \(shown, not hidden\)/);
});

test("trivy suppressions are per-CVE, scoped, stated and expiring", () => {
  assert.match(workflow, /--ignorefile \.trivyignore\.yaml/);
  assert.match(workflow, /--show-suppressed/);
  const ignore = read(".trivyignore.yaml");
  const ledger = read("docs/FORGE_SECURITY_TUNING.md");
  // No wildcards or blanket ignores anywhere in the suppression file.
  assert.doesNotMatch(ignore, /\*/);
  const ids = [...ignore.matchAll(/- id: (CVE-[\d-]+)/g)].map((m) => m[1]);
  assert.deepEqual(ids.sort(), [
    "CVE-2026-109383",
    "CVE-2026-109829",
    "CVE-2026-109869",
    "CVE-2026-140009",
    "CVE-2026-87018",
  ]);
  // Every entry carries an exact purl scope, the lockfile path, a
  // statement and the same short expiry recorded in the ledger.
  assert.equal(ignore.match(/purls:/g)?.length, ids.length);
  assert.equal(ignore.match(/pkg:npm\/(undici|ws)@/g)?.length, 6);
  assert.equal(ignore.match(/- "package-lock\.json"/g)?.length, ids.length);
  assert.equal(ignore.match(/statement: "/g)?.length, ids.length);
  assert.equal(ignore.match(/expired_at: 2027-01-29/g)?.length, ids.length);
  for (const id of ids) {
    assert.ok(ledger.includes(id), `ledger records ${id}`);
  }
  assert.match(ledger, /PartialParsing/);
  assert.match(ledger, /components\/pdf\/EditPdfTool\.tsx:8940/);
  assert.match(ledger, /2027-01-29/);
});
