# Forge Security tuning ledger

Report-only pilot: pinned Semgrep 1.190.0 + Trivy 0.77.0
(`.github/workflows/forge-security.yml`). This ledger records every
triaged finding with its classification, evidence and expiry so a later
gating decision rests on proof, not on a clean-looking count. Strix is
stopped and is not part of this workflow.

## Rules

- No blanket ignores. A suppression is one rule/CVE, scoped to the exact
  file or package version, with a statement and an expiry.
- Suppressed Trivy findings stay visible: the workflow passes
  `--ignorefile .trivyignore.yaml --show-suppressed`.
- An expired suppression is re-triaged from fresh evidence. It is never
  renewed silently, and a suppression is removed as soon as the fixed
  version lands.
- Scan errors are never suppressed. A file the scanner cannot parse is a
  coverage gap and stays visible in the step summary as a warning.
- Gating (failing a job on findings) is a separate owner-approved policy
  step. This ledger does not enable it.

## Evidence run

- Latest completed run at tuning time: Forge Security run 52654642851
  (2026-12-30, head `d0b819199cea54cb0a61b115d911a3e7d96016fa`), both jobs
  success. Confirmed identical on run 52722827141 the same day.
- Semgrep: 0 findings, 1 scan error, 493 files scanned.
- Trivy (CRITICAL,HIGH): 6 vulnerability records (5 unique CVEs),
  0 secrets, 0 misconfigurations. CycloneDX SBOM: 400 components.
- Proven CRITICAL: none. Proven HIGH in production code/dependencies:
  none. All HIGH records are dev-tooling transitive dependencies below.

## Trivy suppressions (`.trivyignore.yaml`, expiry 2027-01-29)

All five entries share this evidence: `undici` and `ws` are not root
dependencies in `package.json`. In `package-lock.json` the vulnerable
copies sit under `@cloudflare/vite-plugin` 1.65.0 (a devDependency) and
its `miniflare` 5.20261019.2-beta, which pins them exactly. The
production Worker/browser bundle contains no Node `undici`/`ws` server.
Dependabot records the undici alerts with scope `development`. The
wrangler subtree already carries fixed copies (`undici` 8.13.1,
`ws` 8.23.1), so the fix is the upstream vite-plugin/miniflare bump;
forcing overrides against exact upstream pins was not done without a
local install test.

| CVE | Package | File | Reason | Expiry |
| --- | --- | --- | --- | --- |
| CVE-2026-109383 | undici 7.29.1 | package-lock.json | Dev-tooling only (miniflare pin); TLS option drop is not reachable in production. Fixed in 7.30.1. | 2027-01-29 |
| CVE-2026-109829 | undici 7.29.1 | package-lock.json | Dev-tooling only (miniflare pin); cache poisoning needs the dev HTTP client, absent in production. Fixed in 7.30.1. | 2027-01-29 |
| CVE-2026-109869 | undici 7.29.1 | package-lock.json | Dev-tooling only (miniflare pin); content-encoding DoS is local-dev only. Fixed in 7.30.1. | 2027-01-29 |
| CVE-2026-87018 | undici 7.29.1 | package-lock.json | Dev-tooling only (miniflare pin); TLS renegotiation DoS is local-dev only. Fixed in 7.30.1. | 2027-01-29 |
| CVE-2026-140009 | ws 8.21.0 + 8.22.0 | package-lock.json | Dev-tooling only (miniflare + vite-plugin pins); Pong-buffering DoS needs a Node ws endpoint, absent in production. Fixed in 8.23.0. | 2027-01-29 |

Review trigger, whichever comes first: expiry 2027-01-29, a
`@cloudflare/vite-plugin`/`miniflare` update, or any of these packages
entering root dependencies. On review, remove entries whose fixed
version has landed; re-triage the rest from the then-latest run.

## Semgrep: no suppressions, one coverage gap

- Findings: 0 across p/typescript, p/react and p/owasp-top-ten. Nothing
  to suppress; no `.semgrepignore` is added.
- Scan error (not suppressed): `PartialParsing` at
  `components/pdf/EditPdfTool.tsx:8940`, the final closing brace of an
  8,940-line / ~415 KB file. The file compiles and ships through normal
  CI, so this is a Semgrep parser limit on a very large file, not a
  syntax defect — but it means Semgrep coverage of this file is partial
  and must not be read as "clean". The workflow now lists scan errors in
  the step summary and emits a warning annotation. Closing the gap
  (splitting the file or a Semgrep upgrade that parses it) is tracked
  here with the same review date, 2027-01-29; excluding the file from
  the scan would be a blanket ignore and is not done.

## Not in scope

- Medium/low findings (the pilot scans CRITICAL,HIGH only), Dependabot
  medium alerts, and any gating policy. Each needs its own owner
  decision with fresh evidence.
