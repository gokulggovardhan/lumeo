import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  adminPurgeKeyUrls,
  handlePublicEdgeCache,
  isAdminMutationRequest,
  publicCacheKeyUrl,
  publicCacheKind,
  purgePublicEdgeCache,
  withBoundedPublicHtmlCacheControl,
  PUBLIC_HTML_PATHS,
  PUBLIC_JSON_PATHS,
  type EdgeCacheLike,
} from "../worker/public-html-cache.ts";

// Error 1102 Batch 1 unit proof: injected fake cache/render/clock,
// no network, no cloned-code execution beyond this module.

const BUILD = "a".repeat(40);

class FakeCache implements EdgeCacheLike {
  store = new Map<string, Response>();
  puts = 0;
  deletes = 0;
  failMatch = false;
  failPut = false;

  async match(request: Request): Promise<Response | undefined> {
    if (this.failMatch) throw new Error("cache unavailable");
    return this.store.get(request.url)?.clone();
  }

  async put(request: Request, response: Response): Promise<void> {
    if (this.failPut) throw new Error("cache unavailable");
    this.puts += 1;
    this.store.set(request.url, response.clone());
  }

  async delete(request: Request): Promise<boolean> {
    this.deletes += 1;
    return this.store.delete(request.url);
  }
}

function htmlRequest(
  pathname: string,
  init: { method?: string; headers?: Record<string, string> } = {},
): Request {
  return new Request(`https://lumeo.in${pathname}`, {
    method: init.method,
    headers: { accept: "text/html", ...(init.headers ?? {}) },
  });
}

function harness(renderImpl?: () => Promise<Response>) {
  const cache = new FakeCache();
  let nowMs = 1_700_000_000_000;
  let renders = 0;
  const pending: Promise<unknown>[] = [];
  const options = {
    cache,
    buildSha: BUILD,
    now: () => nowMs,
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
  };
  const render = async (): Promise<Response> => {
    renders += 1;
    if (renderImpl) return renderImpl();
    return new Response(`<html>render ${renders}</html>`, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy-report-only": "default-src 'self'",
        "x-frame-options": "DENY",
      },
    });
  };
  return {
    cache,
    options,
    render,
    advanceSeconds: (seconds: number) => {
      nowMs += seconds * 1000;
    },
    renders: () => renders,
    settle: async () => {
      await Promise.all(pending.splice(0));
    },
  };
}

test("allowlist covers home, workspace, guides, legal and all 17 tools", () => {
  assert.equal(PUBLIC_HTML_PATHS.length, 27);
  assert.equal(PUBLIC_HTML_PATHS.length + PUBLIC_JSON_PATHS.length, 29);
  // /features 308-redirects to / by design and is never stored:
  // it must stay out of the allowlist (Batch 3 defect guard).
  assert.ok(!PUBLIC_HTML_PATHS.includes("/features"));
  assert.equal(publicCacheKind(htmlRequest("/features")), null);
  for (const pathname of PUBLIC_HTML_PATHS) {
    assert.equal(publicCacheKind(htmlRequest(pathname)), "html", pathname);
  }
  assert.equal(publicCacheKind(htmlRequest("/pdf-tools/edit-sign")), "html");
  assert.equal(publicCacheKind(htmlRequest("/guides/merge-pdf-guide")), "html");
  for (const pathname of PUBLIC_JSON_PATHS) {
    assert.equal(
      publicCacheKind(
        new Request(`https://lumeo.in${pathname}`, {
          headers: { accept: "application/json" },
        }),
      ),
      "json",
      pathname,
    );
    assert.equal(
      publicCacheKind(
        new Request(`https://www.lumeo.in${pathname}`, {
          headers: { accept: "*/*" },
        }),
      ),
      "json",
      pathname,
    );
  }
  // Tracking parameters are stripped, not a cache bypass.
  assert.equal(
    publicCacheKind(htmlRequest("/pdf/merge?utm_source=x&ref=y&gclid=z")),
    "html",
  );
});

test("admin, API, RSC, cookie, query and non-production requests never cache", () => {
  const excluded: Request[] = [
    htmlRequest("/admin"),
    htmlRequest("/admin/login"),
    htmlRequest("/api/build-info"),
    htmlRequest("/api/feedback"),
    htmlRequest("/api/analytics"),
    htmlRequest("/maintenance"),
    htmlRequest("/pdf/unknown-tool"),
    htmlRequest("/pdf/merge/extra"),
    htmlRequest("/pdf-tools/a/b"),
    htmlRequest("/?preview=1"),
    htmlRequest("/pdf/merge", { method: "POST" }),
    htmlRequest("/pdf/merge", { headers: { cookie: "session=1" } }),
    htmlRequest("/pdf/merge", { headers: { rsc: "1" } }),
    htmlRequest("/pdf/merge", {
      headers: { "next-router-prefetch": "1" },
    }),
    htmlRequest("/pdf/merge", {
      headers: { "next-router-state-tree": "%5B%5D" },
    }),
    new Request("https://admin.lumeo.in/", {
      headers: { accept: "text/html" },
    }),
    new Request("https://example.com/", {
      headers: { accept: "text/html" },
    }),
    new Request("https://lumeo.in/pdf/merge", {
      headers: { accept: "application/json" },
    }),
  ];
  for (const request of excluded) {
    assert.equal(publicCacheKind(request), null, request.url);
  }
});

test("MISS stores, HIT serves fresh without re-render, headers bounded", async () => {
  const h = harness();
  const miss = await handlePublicEdgeCache(
    htmlRequest("/pdf/merge?utm_campaign=launch"),
    h.render,
    h.options,
  );
  await h.settle();
  assert.ok(miss);
  assert.equal(miss.headers.get("x-lumeo-edge-cache"), "MISS");
  assert.equal(
    miss.headers.get("cache-control"),
    "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
  );
  assert.equal(await miss.text(), "<html>render 1</html>");
  assert.equal(h.cache.puts, 1);
  const [storedKey] = [...h.cache.store.keys()];
  assert.ok(storedKey.includes(`__lumeo_build=${BUILD}`));
  assert.ok(!storedKey.includes("utm_campaign"));

  h.advanceSeconds(59);
  const hit = await handlePublicEdgeCache(
    htmlRequest("/pdf/merge"),
    h.render,
    h.options,
  );
  await h.settle();
  assert.ok(hit);
  assert.equal(hit.headers.get("x-lumeo-edge-cache"), "HIT");
  assert.equal(await hit.text(), "<html>render 1</html>");
  assert.equal(h.renders(), 1, "fresh HIT must not re-render");
  // Security headers stored with the copy survive the edge serve,
  // and internal cache metadata never leaks to clients.
  assert.equal(
    hit.headers.get("content-security-policy-report-only"),
    "default-src 'self'",
  );
  assert.equal(hit.headers.get("x-frame-options"), "DENY");
  assert.equal(hit.headers.get("x-lumeo-cached-at"), null);
});

test("STALE serves immediately and revalidates in waitUntil", async () => {
  const h = harness();
  await handlePublicEdgeCache(htmlRequest("/"), h.render, h.options);
  await h.settle();

  h.advanceSeconds(61);
  const stale = await handlePublicEdgeCache(
    htmlRequest("/"),
    h.render,
    h.options,
  );
  assert.ok(stale);
  assert.equal(stale.headers.get("x-lumeo-edge-cache"), "STALE");
  assert.equal(await stale.text(), "<html>render 1</html>");
  await h.settle();
  assert.equal(h.renders(), 2, "stale serve must revalidate once");

  const hit = await handlePublicEdgeCache(htmlRequest("/"), h.render, h.options);
  assert.ok(hit);
  assert.equal(hit.headers.get("x-lumeo-edge-cache"), "HIT");
  assert.equal(await hit.text(), "<html>render 2</html>");
});

test("expired entries and build rotation render fresh", async () => {
  const h = harness();
  await handlePublicEdgeCache(htmlRequest("/pdf"), h.render, h.options);
  await h.settle();

  h.advanceSeconds(361);
  const expired = await handlePublicEdgeCache(
    htmlRequest("/pdf"),
    h.render,
    h.options,
  );
  await h.settle();
  assert.equal(expired?.headers.get("x-lumeo-edge-cache"), "MISS");
  assert.equal(h.renders(), 2);

  const rotated = await handlePublicEdgeCache(htmlRequest("/pdf"), h.render, {
    ...h.options,
    buildSha: "b".repeat(40),
  });
  await h.settle();
  assert.equal(rotated?.headers.get("x-lumeo-edge-cache"), "MISS");
  assert.equal(h.renders(), 3, "new build SHA must not serve old keys");
  assert.notEqual(
    publicCacheKeyUrl("/pdf", "html", BUILD),
    publicCacheKeyUrl("/pdf", "html", "b".repeat(40)),
  );

  const disabled = await handlePublicEdgeCache(htmlRequest("/pdf"), h.render, {
    ...h.options,
    buildSha: "",
  });
  assert.equal(disabled, null, "empty build SHA disables the cache");
  assert.equal(h.renders(), 3);
});

test("errors, Set-Cookie and noindex HTML are never cached", async () => {
  const cases: Array<() => Promise<Response>> = [
    async () =>
      new Response("Error 1102", {
        status: 503,
        headers: { "content-type": "text/html" },
      }),
    async () =>
      new Response("<html>ok</html>", {
        headers: {
          "content-type": "text/html",
          "set-cookie": "session=1; Path=/",
        },
      }),
    async () =>
      new Response("<html>hidden</html>", {
        headers: {
          "content-type": "text/html",
          "x-robots-tag": "noindex, nofollow",
        },
      }),
    async () =>
      new Response("{}", {
        headers: { "content-type": "application/json" },
      }),
  ];
  for (const renderImpl of cases) {
    const h = harness(renderImpl);
    const first = await handlePublicEdgeCache(
      htmlRequest("/about"),
      h.render,
      h.options,
    );
    await h.settle();
    assert.ok(first);
    assert.equal(h.cache.puts, 0);
    await handlePublicEdgeCache(htmlRequest("/about"), h.render, h.options);
    await h.settle();
    assert.equal(h.renders(), 2, "uncacheable response must re-render");
  }
});

test("public JSON caches only with a public origin Cache-Control", async () => {
  const publicJson = harness(async () =>
    Response.json([{ id: 1 }], {
      headers: {
        "cache-control":
          "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      },
    }),
  );
  const request = () =>
    new Request("https://lumeo.in/api/public/announcements", {
      headers: { accept: "application/json" },
    });
  const miss = await handlePublicEdgeCache(
    request(),
    publicJson.render,
    publicJson.options,
  );
  await publicJson.settle();
  assert.equal(miss?.headers.get("x-lumeo-edge-cache"), "MISS");
  assert.equal(
    miss?.headers.get("cache-control"),
    "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
  );
  const hit = await handlePublicEdgeCache(
    request(),
    publicJson.render,
    publicJson.options,
  );
  assert.equal(hit?.headers.get("x-lumeo-edge-cache"), "HIT");
  assert.equal(publicJson.renders(), 1);

  const noStore = harness(async () =>
    Response.json([], { headers: { "cache-control": "no-store" } }),
  );
  await handlePublicEdgeCache(request(), noStore.render, noStore.options);
  await noStore.settle();
  assert.equal(noStore.cache.puts, 0, "no-store JSON must never be stored");
});

test("cache failures fail open to a normal render", async () => {
  const matchFails = harness();
  matchFails.cache.failMatch = true;
  const served = await handlePublicEdgeCache(
    htmlRequest("/about"),
    matchFails.render,
    matchFails.options,
  );
  await matchFails.settle();
  assert.equal(served?.status, 200);
  assert.equal(await served?.text(), "<html>render 1</html>");

  const putFails = harness();
  putFails.cache.failPut = true;
  const servedDespitePut = await handlePublicEdgeCache(
    htmlRequest("/about"),
    putFails.render,
    putFails.options,
  );
  await putFails.settle();
  assert.equal(servedDespitePut?.status, 200);
});

test("admin purge list is bounded and purge deletes seeded keys", async () => {
  const urls = adminPurgeKeyUrls(BUILD);
  assert.equal(urls.length, 29);
  assert.ok(
    !urls.some((url) => new URL(url).pathname === "/features"),
    "/features redirect must not be in the purge list",
  );
  assert.ok(urls.length <= 50);
  assert.ok(urls.every((url) => url.includes(`__lumeo_build=${BUILD}`)));
  assert.deepEqual(adminPurgeKeyUrls(""), []);

  const h = harness();
  await handlePublicEdgeCache(htmlRequest("/"), h.render, h.options);
  await handlePublicEdgeCache(htmlRequest("/pdf/split"), h.render, h.options);
  await h.settle();
  assert.equal(h.cache.store.size, 2);
  const purged = await purgePublicEdgeCache(h.options);
  assert.equal(purged, 2);
  assert.equal(h.cache.store.size, 0);
  assert.equal(h.cache.deletes, 29);
});

test("admin mutation detection is POST + success/redirect only", () => {
  const ok = new Response(null, { status: 303 });
  assert.equal(
    isAdminMutationRequest(
      new Request("https://admin.lumeo.in/admin/tools", { method: "POST" }),
      ok,
    ),
    true,
  );
  assert.equal(
    isAdminMutationRequest(
      new Request("https://lumeo.in/admin/tools", { method: "POST" }),
      new Response("ok"),
    ),
    true,
  );
  assert.equal(
    isAdminMutationRequest(
      new Request("https://admin.lumeo.in/admin/tools", { method: "GET" }),
      ok,
    ),
    false,
  );
  assert.equal(
    isAdminMutationRequest(
      new Request("https://admin.lumeo.in/admin/tools", { method: "POST" }),
      new Response("no", { status: 403 }),
    ),
    false,
  );
  assert.equal(
    isAdminMutationRequest(
      new Request("https://lumeo.in/api/feedback", { method: "POST" }),
      ok,
    ),
    false,
  );
});

test("warm script is bounded, secret-free and reports edge state", () => {
  const script = readFileSync("scripts/warm-public-cache.mjs", "utf8");
  assert.match(script, /const CONCURRENCY = 2;/);
  assert.match(script, /"\/pdf\/merge"/);
  assert.match(script, /"\/pdf\/split"/);
  assert.match(script, /"\/api\/analytics\/setting"/);
  assert.doesNotMatch(script, /"\/features"/);
  assert.match(script, /x-lumeo-edge-cache/);
  assert.doesNotMatch(script, /authorization|["']cookie["']\s*:|api[_-]?key\s*[:=]|process\.env\.[A-Z_]*(SECRET|TOKEN|KEY)/i);
});

test("production health warms the edge cache only post-deploy on main push", () => {
  // Error 1102 Batch 2 guard: warming must stay after the exact-SHA
  // deployment wait and freshness verification (build-SHA cache keys
  // mean warming earlier would store the previous build's copies),
  // bounded to 2 passes, main-push only, and failing on any non-200.
  const workflow = readFileSync(
    ".github/workflows/production-health.yml",
    "utf8",
  );
  const deploymentWait = workflow.indexOf(
    "- name: Verify deployed revision and Admin boundary",
  );
  const freshness = workflow.indexOf(
    "- name: Verify production document freshness",
  );
  const warm = workflow.indexOf("- name: Warm public edge cache");
  const seo = workflow.indexOf("- name: Verify crawler SEO readiness");
  assert.ok(deploymentWait >= 0, "deployment wait step must exist");
  assert.ok(freshness > deploymentWait, "freshness after deployment wait");
  assert.ok(warm > freshness, "warm step must run after freshness");
  assert.ok(seo > warm, "warm step must run before crawler SEO checks");
  assert.equal(
    workflow.split("scripts/warm-public-cache.mjs").length - 1,
    1,
    "exactly one warm step",
  );
  const warmStep = workflow.slice(warm, seo);
  assert.match(
    warmStep,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
  );
  assert.match(warmStep, /WARM_PASSES: "2"/);
  assert.match(warmStep, /run: node scripts\/warm-public-cache\.mjs/);
  assert.match(warmStep, /timeout-minutes: 5/);
  // No masking: a failed warm (e.g. transient 1102) fails the job,
  // and there is no retry loop to hide it behind.
  assert.doesNotMatch(warmStep, /continue-on-error/);
  assert.doesNotMatch(warmStep, /retry/i);
  // The workflow itself is push/schedule/manual only; if a pull_request
  // trigger is ever added, this guard forces the warm condition to be
  // re-checked instead of silently warming from PR validation.
  assert.doesNotMatch(workflow, /pull_request/);
  // The script side of the bound: passes capped at 2, non-200 exits 1.
  const script = readFileSync("scripts/warm-public-cache.mjs", "utf8");
  assert.match(script, /Math\.min\(\s*2,/);
  assert.match(script, /if \(failures > 0\) process\.exitCode = 1;/);
});

test("wildcard and absent Accept enter the HTML edge cache (health-check regression)", async () => {
  // Node fetch / curl / monitors send Accept: */* or none. Bypassing
  // the edge cache leaked vinext's malformed ISR header
  // (s-maxage=31536000, valueless stale-while-revalidate) and failed
  // Production Health freshness on 2027-01-01.
  for (const headers of [{ accept: "*/*" }, {}] as Record<string, string>[]) {
    const request = new Request("https://lumeo.in/", { headers });
    assert.equal(publicCacheKind(request), "html");
  }
  const h = harness(async () =>
    new Response("<html>home</html>", {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "s-maxage=31536000, stale-while-revalidate",
      },
    }),
  );
  const miss = await handlePublicEdgeCache(
    new Request("https://lumeo.in/", { headers: { accept: "*/*" } }),
    h.render,
    h.options,
  );
  assert.ok(miss);
  assert.equal(
    miss.headers.get("cache-control"),
    "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
  );
  assert.equal(miss.headers.get("x-lumeo-edge-cache"), "MISS");
  const hit = await handlePublicEdgeCache(
    new Request("https://lumeo.in/", { headers: { accept: "*/*" } }),
    h.render,
    h.options,
  );
  assert.ok(hit);
  assert.equal(hit.headers.get("x-lumeo-edge-cache"), "HIT");
  assert.equal(
    hit.headers.get("cache-control"),
    "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
  );
});

test("bounded Cache-Control guard covers bypasses, leaves admin/API untouched", () => {
  const vinext = () =>
    new Response("<html>x</html>", {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "s-maxage=31536000, stale-while-revalidate",
      },
    });
  const bounded =
    "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
  // HEAD bypass.
  assert.equal(
    withBoundedPublicHtmlCacheControl(
      new Request("https://lumeo.in/", { method: "HEAD" }),
      vinext(),
    ).headers.get("cache-control"),
    bounded,
  );
  // Cookie (personalised) bypass is no-store.
  assert.equal(
    withBoundedPublicHtmlCacheControl(
      new Request("https://lumeo.in/", { headers: { cookie: "a=b" } }),
      vinext(),
    ).headers.get("cache-control"),
    "no-store",
  );
  // Admin and API paths unchanged.
  for (const url of [
    "https://lumeo.in/admin/login",
    "https://lumeo.in/api/build-info",
    "https://admin.lumeo.in/admin/login",
  ]) {
    assert.equal(
      withBoundedPublicHtmlCacheControl(new Request(url), vinext()).headers.get(
        "cache-control",
      ),
      "s-maxage=31536000, stale-while-revalidate",
      url,
    );
  }
});

test("Authorization-bearing requests never use the shared public cache", () => {
  const auth = { authorization: "Bearer probe" };
  assert.equal(
    publicCacheKind(new Request("https://lumeo.in/", { headers: auth })),
    null,
  );
  assert.equal(
    withBoundedPublicHtmlCacheControl(
      new Request("https://lumeo.in/", { headers: auth }),
      new Response("<html>x</html>", {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "s-maxage=31536000, stale-while-revalidate",
        },
      }),
    ).headers.get("cache-control"),
    "no-store",
  );
});
