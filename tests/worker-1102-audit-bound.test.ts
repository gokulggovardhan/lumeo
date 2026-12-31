import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Error 1102 root-cause guard (Signature Premium V1.0 stream A,
// 2026-12-31). Evidence: Cloudflare Production Audit run 52879187108
// browser smoke failed twice against production. Trace network
// summary shows the documents themselves returning HTTP 503
// (/pdf/edit, /heic-to-jpeg, /pdf/crop) plus the tiny
// /api/public/announcements and /api/analytics/setting calls, with
// the error-context snapshot rendering Cloudflare's "Error 1102
// Worker exceeded resource limits" page; the same routes returned
// 200 minutes later and the audit passed on the next head.
//
// Root cause: every document/API request runs the full vinext SSR
// handler in the Worker (no edge HTML cache; the release-freshness
// contract forbids CF-Cache-Status HIT / positive public document
// TTL), catalog + SEO data are KV-cached for 24 h but still read and
// parsed per render, and each pageview adds announcements +
// analytics-setting Worker invocations. On Workers Free (10 ms CPU
// per request, 128 MB per isolate) concurrent uncached SSR under
// parallel audit load intermittently exceeds the resource limit.
// CPU-vs-memory outcome (exceededCpu vs exceededMemory) needs
// Workers Logs, which this repo's tooling cannot read.
//
// This guard pins the bounded mitigation: live-production audit
// jobs are serialized, browser parallelism stays at one worker, and
// a 1102 document failure is named immediately. No timeout is
// weakened anywhere below.
//
// Owner decision 2027-01-01: the ₹0 prerender + edge-cache hybrid
// is approved. Batch 1 ships the bounded public edge cache
// (allowlist-only HTML/JSON, 60 s fresh + 300 s
// stale-while-revalidate, build-SHA keys, admin best-effort purge,
// warm script) under the updated bounded freshness contract. A
// CPU-limit increase remains a paid-plan owner decision and must
// never ride along.

function read(path: string) {
  return readFileSync(path, "utf8");
}

function jobBlock(workflow: string, job: string, nextJob?: string) {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  assert.ok(start >= 0, `job ${job} must exist`);
  const stop = nextJob
    ? workflow.indexOf(`\n  ${nextJob}:\n`, start)
    : workflow.length;
  assert.ok(stop > start, `job ${job} block must be bounded`);
  return workflow.slice(start, stop);
}

test("live-production audit jobs are serialized, local comparison stays parallel", () => {
  const workflow = read(".github/workflows/cloudflare-production-audit.yml");
  const browser = jobBlock(workflow, "browser-production");
  // Ordering only, coverage preserved: the browser smoke still runs
  // when the curl audit fails, it just no longer piles concurrent
  // SSR load onto production at the same time.
  assert.match(browser, /needs: audit-production/);
  assert.match(browser, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(browser, /timeout-minutes: 35/);

  const compare = jobBlock(
    workflow,
    "compare-edit-pdf-runtimes",
    "browser-production",
  );
  assert.doesNotMatch(
    compare,
    /needs:/,
    "local-only Edit runtime comparison must stay parallel",
  );
});

test("production browser smoke stays single-worker and names 1102 immediately", () => {
  const config = read("playwright.cloudflare-production.config.ts");
  assert.match(config, /fullyParallel: false/);
  assert.match(config, /workers: 1/);
  assert.match(config, /timeout: 180_000/);

  const spec = read("e2e/cloudflare-production.spec.ts");
  assert.match(spec, /async function gotoDocumentOk\(/);
  assert.match(spec, /Error 1102 \(Worker exceeded resource limits\)/);
  assert.match(spec, /await gotoDocumentOk\(page, "\/pdf\/edit"\)/);
  assert.match(spec, /await gotoDocumentOk\(page, pathname\)/);
  // No direct goto may bypass the document-status assertion, and
  // the readiness timeouts are unchanged (never weakened to hide
  // a resource-limit failure).
  assert.equal(spec.match(/page\.goto\(/g)?.length, 1);
  assert.match(spec, /timeout: 30_000/);
});

test("owner-approved bounded edge cache ships, CPU limit unchanged", () => {
  const worker = read("worker/index.ts");
  assert.match(worker, /handlePublicEdgeCache/);
  assert.match(worker, /purgePublicEdgeCache/);
  assert.match(worker, /waitUntil/);

  const cache = read("worker/public-html-cache.ts");
  assert.match(cache, /caches/);
  assert.match(cache, /PUBLIC_CACHE_FRESH_SECONDS = 60/);
  assert.match(cache, /PUBLIC_CACHE_STALE_SECONDS = 300/);
  assert.match(
    cache,
    /"public, max-age=0, s-maxage=60, stale-while-revalidate=300"/,
  );
  // Allowlist only: admin/API surfaces are never cacheable paths.
  // ("/admin" appears once for purge detection, never as an
  // allowlist entry — check the allowlist block itself.)
  const allowlist = cache.slice(
    cache.indexOf("PUBLIC_HTML_PATHS"),
    cache.indexOf("const HTML_PATH_SET"),
  );
  assert.doesNotMatch(allowlist, /admin|build-info|maintenance/);
  assert.match(cache, /"\/pdf\/merge"/);
  assert.match(cache, /"\/pdf\/split"/);
  assert.match(cache, /"\/api\/public\/announcements"/);
  assert.match(cache, /"\/api\/analytics\/setting"/);
  // Build-SHA key rotation is the deploy purge.
  assert.match(cache, /__lumeo_build/);
  assert.match(cache, /LUMEO_BUILD_SHA/);

  const wrangler = read("wrangler.jsonc");
  assert.doesNotMatch(
    wrangler,
    /cpu_ms/,
    "raising the CPU limit is a paid-plan owner decision, not a code fix",
  );
});
