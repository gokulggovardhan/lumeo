import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Follow-up to #720 (workspace-production-certification.yml): the same
// redirect-masking flaw existed in the three workflows below. A public route
// redirected (30x) to /admin/login or a fallback page must fail the 200 gate,
// never pass because curl followed the redirect to an unrelated HTTP 200.
// All routes checked here are canonical https://lumeo.in URLs: worker
// canonical routing (worker/canonical-routing.ts) only redirects http and
// www hosts, and next.config.ts defines no redirects, so no listed route
// legitimately redirects. Canonical http/www and /admin redirects are
// asserted separately in those workflows without following them.

function readWorkflow(name: string) {
  return readFileSync(`.github/workflows/${name}`, "utf8");
}

function step(workflow: string, begin: string, end?: string) {
  const start = workflow.indexOf(begin);
  assert.ok(start >= 0, `expected step "${begin}" must exist`);
  const stop = end ? workflow.indexOf(end, start) : workflow.length;
  assert.ok(stop > start, `expected step "${end}" after "${begin}"`);
  return workflow.slice(start, stop);
}

function assertRefusesRedirects(smoke: string) {
  assert.match(smoke, /--max-redirs 0/);
  assert.doesNotMatch(smoke, /--location|--location-trusted|--follow/);
}

test("production health route smoke refuses redirects to unrelated HTTP 200 pages", () => {
  const workflow = readWorkflow("production-health.yml");
  const smoke = step(
    workflow,
    "- name: Verify production routes",
    "- name: Verify deployed revision and Admin boundary",
  );
  for (const route of [
    "/",
    "/pdf",
    "/pdf/merge",
    "/pdf/split",
    "/pdf/compress",
    "/pdf/jpg-to-pdf",
    "/pdf/pdf-to-jpg",
    "/guides",
    "/about",
    "/privacy",
    "/terms",
    "/contact",
    "/security",
    "/accessibility",
    "/sitemap.xml",
    "/robots.txt",
  ]) {
    assert.match(smoke, new RegExp(`"${route.replaceAll("/", "\\/")}"`));
  }
  assertRefusesRedirects(smoke);
  assert.match(smoke, /if \[ "\$status_code" != "200" \]/);
  assert.match(smoke, /exit 1/);
});

test("production health social images are judged on the single HEAD response", () => {
  const workflow = readWorkflow("production-health.yml");
  const smoke = step(workflow, "- name: Verify production social images");
  assert.match(smoke, /"\/opengraph-image"/);
  assert.match(smoke, /"\/twitter-image"/);
  assert.match(smoke, /--head/);
  assertRefusesRedirects(smoke);
  // Status and content-type come from that one response; a 302 to an image
  // elsewhere must fail the 200 gate instead of passing via its target.
  assert.match(smoke, /if \[ "\$status_code" != "200" \]/);
  assert.match(smoke, /image\/\*/);
  assert.match(smoke, /exit 1/);
});

test("production health PR validation route smoke refuses redirects", () => {
  const workflow = readWorkflow("production-health-pr-validation.yml");
  const smoke = step(
    workflow,
    "- name: Verify representative live production routes",
    "- name: Verify live production revision metadata",
  );
  for (const route of [
    "/",
    "/pdf",
    "/pdf/merge",
    "/pdf/split",
    "/pdf/compress",
    "/robots.txt",
    "/sitemap.xml",
  ]) {
    assert.ok(smoke.includes(route), `route ${route} must stay in the smoke list`);
  }
  assertRefusesRedirects(smoke);
  assert.match(smoke, /test "\$status" = "200"/);
  assert.match(smoke, /exit 1/);
});

test("cloudflare production audit route smoke refuses redirects", () => {
  const workflow = readWorkflow("cloudflare-production-audit.yml");
  const smoke = step(
    workflow,
    "- name: Verify representative production routes",
    "- name: Verify canonical metadata, robots and sitemap",
  );
  for (const route of [
    "/",
    "/pdf-tools",
    "/pdf/merge",
    "/pdf/compress",
    "/pdf/edit",
    "/pdf/crop",
    "/pdf/watermark",
    "/heic-to-jpeg",
    "/sitemap.xml",
    "/robots.txt",
    "/favicon.ico",
  ]) {
    assert.ok(smoke.includes(route), `route ${route} must stay in the smoke list`);
  }
  assertRefusesRedirects(smoke);
  assert.match(smoke, /\[ "\$status" = "200" \]/);
  assert.match(smoke, /exit 1/);
});

test("no production health or audit workflow follows redirects anywhere", () => {
  // Stronger whole-file guard: after this fix none of these workflows needs
  // redirect following at all (canonical/admin redirects are asserted from
  // the raw 30x response), so re-adding it in any step fails here.
  for (const name of [
    "production-health.yml",
    "production-health-pr-validation.yml",
    "cloudflare-production-audit.yml",
    "workspace-production-certification.yml",
  ]) {
    assert.doesNotMatch(
      readWorkflow(name),
      /--location|--location-trusted/,
      `${name} must not follow redirects`,
    );
  }
});

test("admin boundary asserts the admin-host truth exactly, never the old apex login", () => {
  // Owner-approved 2026-12-23: apex/www /admin* 308s to the same path on
  // admin.lumeo.in, whose root 307s signed-out users to /admin/login and
  // which alone serves login/session. The pre-subdomain assertions (apex
  // /admin -> /admin/login, apex /admin/login 200) failed production
  // health run 51463172077; pin the new hops so they cannot regress.
  const health = step(
    readWorkflow("production-health.yml"),
    "- name: Verify deployed revision and Admin boundary",
    "- name: Verify production document freshness",
  );
  const certification = step(
    readWorkflow("workspace-production-certification.yml"),
    "- name: Verify production Admin boundary",
    "- name: Install deterministic document fidelity tooling",
  );
  for (const boundary of [health, certification]) {
    assert.ok(boundary.includes('"$base_url/admin"'));
    assert.ok(boundary.includes('"$base_url/admin/login"'));
    assert.ok(boundary.includes('[ "$admin_status" != "308" ]'));
    assert.ok(
      boundary.includes('[ "$admin_location" != "https://admin.lumeo.in/admin" ]'),
    );
    assert.ok(boundary.includes('[ "$apex_login_status" != "308" ]'));
    assert.ok(
      boundary.includes(
        '[ "$apex_login_location" != "https://admin.lumeo.in/admin/login" ]',
      ),
    );
    assert.ok(boundary.includes('admin_base_url="https://admin.lumeo.in"'));
    assert.ok(boundary.includes('"$admin_base_url/admin/login"'));
    assert.ok(boundary.includes('[ "$login_status" != "200" ]'));
    assert.match(boundary, /private\*no-store/);
    // Old apex-login truth must not return in any form.
    assert.doesNotMatch(boundary, /\*"\/admin\/login"\*/);
    assert.doesNotMatch(boundary, /302\|303\|307\|308/);
  }
  // Health additionally pins the admin root hop, login noindex and the
  // signed-out session check on the admin host (not the apex).
  assert.ok(health.includes('"$admin_base_url/"'));
  assert.ok(health.includes('[ "$root_status" != "307" ]'));
  assert.ok(health.includes('[ "$root_location" != "/admin/login" ]'));
  assert.match(health, /x-robots-tag/);
  assert.match(health, /\*noindex\*/);
  assert.ok(health.includes('"$admin_base_url/admin/session"'));
  assert.doesNotMatch(health, /\$base_url\/admin\/session/);

  const audit = step(
    readWorkflow("cloudflare-production-audit.yml"),
    "- name: Verify Admin is redirect-protected and non-cacheable",
    "- name: Verify current static JavaScript chunk is fetchable",
  );
  assert.ok(audit.includes('[ "$status" = "308" ]'));
  assert.ok(audit.includes('[ "$location" = "https://admin.lumeo.in/admin" ]'));
  assert.ok(audit.includes("https://admin.lumeo.in/admin/login"));
  assert.ok(audit.includes('[ "$login_status" = "200" ]'));
  assert.match(audit, /no-store/);
  assert.match(audit, /noindex/);
  assert.doesNotMatch(audit, /https:\/\/lumeo\.in\/admin\/login/);
  assert.doesNotMatch(audit, /301\|302\|303\|307\|308/);
});
