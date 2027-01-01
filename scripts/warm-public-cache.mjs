#!/usr/bin/env node
// Edge prerender warming for the bounded public cache (Error 1102
// Batch 1). Run after a deploy so the first real visitors hit a warm
// edge copy instead of paying full SSR: each allowlisted public
// route is fetched once (bounded concurrency 2, no secrets, no
// cookies), which populates the colo that serves this script.
// Other colos warm on first real traffic within the same contract;
// run again to observe X-Lumeo-Edge-Cache: HIT in this colo.
//
// Usage: node scripts/warm-public-cache.mjs [baseUrl]
//        LUMEO_PRODUCTION_URL=https://lumeo.in node scripts/warm-public-cache.mjs
//        WARM_PASSES=2 (max 2) repeats the pass to verify HITs.

// /features is excluded: it 308-redirects to / by design and is
// never stored by the edge cache, so warming it always fails.
const HTML_ROUTES = [
  "/",
  "/pdf",
  "/pdf-tools",
  "/guides",
  "/about",
  "/privacy",
  "/terms",
  "/security",
  "/accessibility",
  "/contact",
  "/pdf/merge",
  "/pdf/split",
  "/pdf/organize",
  "/pdf/compress",
  "/pdf/edit",
  "/pdf/crop",
  "/pdf/sign",
  "/pdf/watermark",
  "/pdf/page-numbers",
  "/pdf/header-footer",
  "/pdf/jpg-to-pdf",
  "/pdf/pdf-to-jpg",
  "/pdf/extract-text",
  "/heic-to-jpeg",
  "/pdf/word-to-pdf",
  "/pdf/pdf-to-word",
  "/pdf/html-to-pdf",
];

const JSON_ROUTES = ["/api/public/announcements", "/api/analytics/setting"];

const CONCURRENCY = 2;

async function warmRoute(baseUrl, pathname, accept) {
  const started = Date.now();
  try {
    const response = await fetch(new URL(pathname, baseUrl), {
      headers: { accept, "user-agent": "lumeo-cache-warmer" },
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    await response.arrayBuffer(); // drain so the Worker completes
    return {
      pathname,
      status: response.status,
      ms: Date.now() - started,
      edgeCache: response.headers.get("x-lumeo-edge-cache") ?? "-",
      cfCacheStatus: response.headers.get("cf-cache-status") ?? "-",
    };
  } catch (error) {
    return {
      pathname,
      status: 0,
      ms: Date.now() - started,
      edgeCache: "-",
      cfCacheStatus: "-",
      error: error instanceof Error ? error.name : "fetch failed",
    };
  }
}

async function warmPass(baseUrl) {
  const jobs = [
    ...HTML_ROUTES.map((pathname) => ({ pathname, accept: "text/html" })),
    ...JSON_ROUTES.map((pathname) => ({
      pathname,
      accept: "application/json",
    })),
  ];
  const results = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const index = next;
      next += 1;
      results[index] = await warmRoute(
        baseUrl,
        jobs[index].pathname,
        jobs[index].accept,
      );
    }
  }
  await Promise.all(
    Array.from({ length: CONCURRENCY }, () => worker()),
  );
  return results;
}

async function main() {
  const baseUrl = process.argv[2] || process.env.LUMEO_PRODUCTION_URL || "https://lumeo.in";
  const passes = Math.min(
    2,
    Math.max(1, Number(process.env.WARM_PASSES ?? 1) || 1),
  );
  let failures = 0;
  for (let pass = 1; pass <= passes; pass += 1) {
    const results = await warmPass(baseUrl);
    for (const result of results) {
      const ok = result.status === 200;
      if (!ok) failures += 1;
      console.log(
        `${ok ? "OK " : "FAIL"} pass=${pass} ${result.pathname} status=${result.status} ${result.ms}ms x-lumeo-edge-cache=${result.edgeCache} cf-cache-status=${result.cfCacheStatus}${result.error ? ` error=${result.error}` : ""}`,
      );
    }
    const hits = results.filter((r) => r.edgeCache === "HIT").length;
    const stale = results.filter((r) => r.edgeCache === "STALE").length;
    const misses = results.filter((r) => r.edgeCache === "MISS").length;
    console.log(
      `pass ${pass}: ${results.length} routes, HIT=${hits} STALE=${stale} MISS=${misses} failures=${results.filter((r) => r.status !== 200).length}`,
    );
  }
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
