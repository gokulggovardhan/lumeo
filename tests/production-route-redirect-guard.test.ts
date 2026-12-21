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
  ]) {
    assert.doesNotMatch(
      readWorkflow(name),
      /--location|--location-trusted/,
      `${name} must not follow redirects`,
    );
  }
});
