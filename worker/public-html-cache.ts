// Bounded public edge cache (Error 1102 Batch 1, owner-approved
// 2027-01-01 prerender + edge-cache hybrid at ₹0).
//
// Root cause: every public document ran full vinext SSR in the Worker
// (Workers Free 10 ms CPU/request), so parallel uncached SSR
// intermittently exceeded resource limits (Error 1102). This module
// hand-rolls stale-while-revalidate on the Workers Cache API
// (caches.default) for an explicit allowlist of public HTML pages and
// two public JSON endpoints only. Page content is unchanged; Merge
// (locked) and Split (protected) render exactly as before, they are
// simply served from the edge for a bounded window.
//
// Contract:
// - Only GET on lumeo.in/www, no Cookie, no RSC/prefetch headers, and
//   no query string beyond stripped tracking parameters.
// - Cache key includes the build SHA, so a deploy rotates every key
//   (deploy purge by rotation). Empty build SHA disables the cache.
// - Fresh 60 s, then stale-while-revalidate for a further 300 s: a
//   stale response is served immediately and re-rendered in
//   waitUntil. Stored copies carry s-maxage=360 + x-lumeo-cached-at.
// - Only 200 responses are stored: HTML must be text/html with no
//   Set-Cookie and no X-Robots-Tag noindex; JSON must already carry a
//   public Cache-Control from the origin. Errors are never cached.
// - Any cache error fails open to a normal render.
// - Admin mutations best-effort purge the allowlist keys in the colo
//   that handled the mutation; other colos are bounded by the 60 s
//   fresh TTL (the approved catalog/maintenance propagation window).
//   Catalog/maintenance fail-closed SSR itself is unchanged.

export const PUBLIC_CACHE_FRESH_SECONDS = 60;
export const PUBLIC_CACHE_STALE_SECONDS = 300;
export const PUBLIC_CACHE_STORE_SECONDS =
  PUBLIC_CACHE_FRESH_SECONDS + PUBLIC_CACHE_STALE_SECONDS;

export const PUBLIC_HTML_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
export const PUBLIC_JSON_CACHE_CONTROL =
  "public, max-age=60, s-maxage=60, stale-while-revalidate=300";

const PUBLIC_HOSTS = new Set(["lumeo.in", "www.lumeo.in"]);
const ADMIN_HOST = "admin.lumeo.in";

// Exact public HTML allowlist. Dynamic guide/category slugs are
// matched by the bounded patterns in isAllowlistedHtmlPath below.
// /features is deliberately excluded: it is a 308 redirect to /
// by design, and only 200 responses are stored, so allowlisting
// or warming it could never produce a cache hit (Batch 3 defect:
// production health warm failed on its 308 while all 29 real
// routes passed).
export const PUBLIC_HTML_PATHS: readonly string[] = [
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
  // The 17 tool routes (content unchanged; Merge locked, Split
  // protected — caching only, no page/component change).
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

export const PUBLIC_JSON_PATHS: readonly string[] = [
  "/api/public/announcements",
  "/api/analytics/setting",
];

const HTML_PATH_SET = new Set(PUBLIC_HTML_PATHS);
const JSON_PATH_SET = new Set(PUBLIC_JSON_PATHS);

// Tracking parameters never change the rendered page; they are
// stripped from the cache key. Any other query parameter skips the
// cache entirely (the request renders normally).
const TRACKING_PARAMS = new Set(["ref", "gclid", "fbclid"]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

function isAllowlistedHtmlPath(pathname: string): boolean {
  if (HTML_PATH_SET.has(pathname)) return true;
  // Tool category pages: /pdf-tools/<category> (single slug segment).
  if (/^\/pdf-tools\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pathname)) return true;
  // Guide pages: /guides/<slug>[/<slug>...] (slug segments only).
  if (/^\/guides(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/.test(pathname)) return true;
  return false;
}

export type PublicCacheKind = "html" | "json";

export interface EdgeCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
  delete(request: Request): Promise<boolean>;
}

export interface PublicEdgeCacheOptions {
  cache?: EdgeCacheLike | null;
  buildSha?: string;
  now?: () => number;
  waitUntil?: (promise: Promise<unknown>) => void;
}

function defaultCache(): EdgeCacheLike | null {
  const caches = (
    globalThis as { caches?: { default?: EdgeCacheLike } }
  ).caches;
  return caches?.default ?? null;
}

export function currentBuildSha(): string {
  // Replaced at build time by the vite define in vite.config.ts.
  return (process.env.LUMEO_BUILD_SHA ?? "").trim();
}

function resolveBuildSha(options: PublicEdgeCacheOptions): string {
  return (options.buildSha ?? currentBuildSha()).trim();
}

function hasRscOrPrefetchHeaders(request: Request): boolean {
  const headers = request.headers;
  if (headers.get("rsc") !== null) return true;
  if (headers.get("next-router-prefetch") !== null) return true;
  if (headers.get("next-router-state-tree") !== null) return true;
  if (headers.get("next-router-segment-prefetch") !== null) return true;
  const purpose = (
    headers.get("purpose") ??
    headers.get("sec-purpose") ??
    ""
  ).toLowerCase();
  return purpose.includes("prefetch");
}

/**
 * Classify a request for the public edge cache, or return null when
 * the request must render normally (admin/API/RSC/personalised/…).
 */
export function publicCacheKind(request: Request): PublicCacheKind | null {
  if (request.method !== "GET") return null;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (!PUBLIC_HOSTS.has(url.hostname.toLowerCase())) return null;
  if (request.headers.get("cookie") !== null) return null;
  // Auth-bearing requests never enter or serve from the shared
  // public cache, even on allowlisted paths (hardening 2027-01-02).
  if (request.headers.get("authorization") !== null) return null;
  if (hasRscOrPrefetchHeaders(request)) return null;
  for (const name of url.searchParams.keys()) {
    if (!isTrackingParam(name)) return null;
  }

  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (isAllowlistedHtmlPath(url.pathname)) {
    // Browsers send text/html, but monitors, curl and Node fetch send
    // */* or no Accept at all. Those requests must still enter the
    // bounded edge cache: bypassing it leaked vinext's ISR header
    // (s-maxage=31536000, valueless stale-while-revalidate) to
    // production and failed the freshness health check
    // (2027-01-01). Explicit non-HTML Accept still bypasses.
    const ranges = accept
      .split(",")
      .map((part) => part.split(";")[0].trim());
    return ranges.some(
      (range) =>
        range === "" ||
        range === "*/*" ||
        range === "text/*" ||
        range === "text/html",
    )
      ? "html"
      : null;
  }
  if (JSON_PATH_SET.has(url.pathname)) {
    return accept.includes("application/json") || accept.includes("*/*")
      ? "json"
      : null;
  }
  return null;
}

/**
 * Bound the Cache-Control of every allowlisted public HTML response
 * that bypassed the edge cache (HEAD, cookie, RSC/prefetch,
 * non-tracking query, cache-disabled render). Without this, vinext's
 * ISR default (s-maxage=31536000, valueless stale-while-revalidate)
 * reaches shared caches and non-browser clients unchanged.
 * Personalised variants are no-store; plain variants get the same
 * bounded public header as edge-cache serves. Admin/API/non-HTML
 * responses are returned untouched.
 */
export function withBoundedPublicHtmlCacheControl(
  request: Request,
  response: Response,
): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return response;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return response;
  }
  if (!PUBLIC_HOSTS.has(url.hostname.toLowerCase())) return response;
  if (!isAllowlistedHtmlPath(url.pathname)) return response;
  if (response.status !== 200) return response;
  const contentType = (
    response.headers.get("content-type") ?? ""
  ).toLowerCase();
  if (!contentType.includes("text/html")) return response;
  const personalised =
    request.headers.get("cookie") !== null ||
    request.headers.get("authorization") !== null ||
    hasRscOrPrefetchHeaders(request) ||
    response.headers.get("set-cookie") !== null ||
    (response.headers.get("x-robots-tag") ?? "")
      .toLowerCase()
      .includes("noindex") ||
    [...url.searchParams.keys()].some((name) => !isTrackingParam(name));
  const headers = new Headers(response.headers);
  headers.set(
    "Cache-Control",
    personalised ? "no-store" : PUBLIC_HTML_CACHE_CONTROL,
  );
  headers.delete("content-length");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Normalised cache key URL: apex host, no tracking query, build SHA
 * included so every deploy rotates (purges) all keys.
 */
export function publicCacheKeyUrl(
  pathname: string,
  kind: PublicCacheKind,
  buildSha: string,
): string {
  const key = new URL(pathname, "https://lumeo.in");
  key.searchParams.set("__lumeo_build", buildSha);
  key.searchParams.set("__lumeo_kind", kind);
  return key.toString();
}

function cacheKeyRequest(
  request: Request,
  kind: PublicCacheKind,
  buildSha: string,
): Request {
  const pathname = new URL(request.url).pathname;
  return new Request(publicCacheKeyUrl(pathname, kind, buildSha), {
    method: "GET",
  });
}

function isCacheableResponse(
  response: Response,
  kind: PublicCacheKind,
): boolean {
  if (response.status !== 200) return false;
  if (response.headers.get("set-cookie") !== null) return false;
  const robots = (response.headers.get("x-robots-tag") ?? "").toLowerCase();
  if (robots.includes("noindex")) return false;
  const contentType = (
    response.headers.get("content-type") ?? ""
  ).toLowerCase();
  const cacheControl = (
    response.headers.get("cache-control") ?? ""
  ).toLowerCase();
  if (kind === "html") {
    return contentType.includes("text/html");
  }
  // Public JSON: only cache what the origin already marked public.
  // Error branches use no-store and are therefore never stored.
  return (
    contentType.includes("application/json") &&
    /(?:^|,)\s*public(?:\s|,|$)/.test(cacheControl) &&
    !cacheControl.includes("no-store") &&
    !cacheControl.includes("private")
  );
}

function clientCacheControl(kind: PublicCacheKind): string {
  return kind === "html"
    ? PUBLIC_HTML_CACHE_CONTROL
    : PUBLIC_JSON_CACHE_CONTROL;
}

function storedCopy(response: Response, nowMs: number): Response {
  const headers = new Headers(response.headers);
  headers.set(
    "Cache-Control",
    `public, max-age=0, s-maxage=${PUBLIC_CACHE_STORE_SECONDS}`,
  );
  headers.set("x-lumeo-cached-at", String(nowMs));
  headers.delete("x-lumeo-edge-cache");
  headers.delete("set-cookie");
  // Eligibility already excludes cookie/RSC variants, so the stored
  // copy must not vary on them (a Vary would fragment cache matching).
  headers.delete("vary");
  headers.delete("content-length");
  return new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function servedCopy(
  response: Response,
  kind: PublicCacheKind,
  state: "HIT" | "STALE" | "MISS",
): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", clientCacheControl(kind));
  headers.set("X-Lumeo-Edge-Cache", state);
  headers.delete("x-lumeo-cached-at");
  headers.delete("content-length");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function schedule(
  options: PublicEdgeCacheOptions,
  promise: Promise<unknown>,
): void {
  const guarded = promise.catch(() => undefined);
  if (options.waitUntil) {
    options.waitUntil(guarded);
  } else {
    void guarded;
  }
}

async function renderAndStore(
  request: Request,
  kind: PublicCacheKind,
  cache: EdgeCacheLike,
  keyRequest: Request,
  render: () => Promise<Response>,
  options: PublicEdgeCacheOptions,
  nowMs: number,
): Promise<Response> {
  const response = await render();
  if (!isCacheableResponse(response, kind)) {
    // Errors / no-store / personalised responses are never stored and
    // keep their origin headers; only the measurement header is added.
    const headers = new Headers(response.headers);
    headers.set("X-Lumeo-Edge-Cache", "MISS");
    headers.delete("content-length");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  schedule(
    options,
    cache.put(keyRequest, storedCopy(response, nowMs)),
  );
  return servedCopy(response, kind, "MISS");
}

/**
 * Serve an allowlisted public request from the edge cache, or return
 * null when the caller must render normally (not allowlisted, cache
 * disabled by an empty build SHA, or no Cache API available).
 * Cache failures fail open to a normal render.
 */
export async function handlePublicEdgeCache(
  request: Request,
  render: () => Promise<Response>,
  options: PublicEdgeCacheOptions = {},
): Promise<Response | null> {
  const kind = publicCacheKind(request);
  if (!kind) return null;
  const buildSha = resolveBuildSha(options);
  if (!buildSha) return null;
  const cache = options.cache === undefined ? defaultCache() : options.cache;
  if (!cache) return null;

  const now = options.now ?? Date.now;
  const nowMs = now();
  const keyRequest = cacheKeyRequest(request, kind, buildSha);

  let cached: Response | undefined;
  try {
    cached = await cache.match(keyRequest.clone());
  } catch {
    cached = undefined; // fail open: render normally below
  }

  if (cached) {
    const cachedAt = Number(cached.headers.get("x-lumeo-cached-at"));
    if (Number.isFinite(cachedAt) && cachedAt > 0) {
      const ageSeconds = Math.max(0, (nowMs - cachedAt) / 1000);
      if (ageSeconds < PUBLIC_CACHE_FRESH_SECONDS) {
        return servedCopy(cached, kind, "HIT");
      }
      if (ageSeconds < PUBLIC_CACHE_STORE_SECONDS) {
        // Serve stale immediately; re-render + store in the
        // background. A failed revalidation keeps the stale copy.
        schedule(
          options,
          (async () => {
            const fresh = await render();
            if (isCacheableResponse(fresh, kind)) {
              await cache.put(
                keyRequest.clone(),
                storedCopy(fresh, now()),
              );
            }
          })(),
        );
        return servedCopy(cached, kind, "STALE");
      }
    }
    // Expired or unparseable age: fall through to a fresh render.
  }

  return renderAndStore(
    request,
    kind,
    cache,
    keyRequest,
    render,
    options,
    nowMs,
  );
}

/**
 * Every enumerable allowlist key for admin purge (dynamic guide /
 * category slugs cannot be enumerated; they are bounded by the 60 s
 * fresh TTL). 27 HTML + 2 JSON = 29 keys, within the ≤50 budget.
 */
export function adminPurgeKeyUrls(buildSha: string): string[] {
  if (!buildSha.trim()) return [];
  return [
    ...PUBLIC_HTML_PATHS.map((pathname) =>
      publicCacheKeyUrl(pathname, "html", buildSha),
    ),
    ...PUBLIC_JSON_PATHS.map((pathname) =>
      publicCacheKeyUrl(pathname, "json", buildSha),
    ),
  ];
}

/** Best-effort purge of the allowlist keys in this colo. */
export async function purgePublicEdgeCache(
  options: PublicEdgeCacheOptions = {},
): Promise<number> {
  const buildSha = resolveBuildSha(options);
  if (!buildSha) return 0;
  const cache = options.cache === undefined ? defaultCache() : options.cache;
  if (!cache) return 0;
  const urls = adminPurgeKeyUrls(buildSha);
  const results = await Promise.allSettled(
    urls.map((url) => cache.delete(new Request(url, { method: "GET" }))),
  );
  return results.filter(
    (result) => result.status === "fulfilled" && result.value,
  ).length;
}

/**
 * True after a successful/redirect admin mutation POST (admin host
 * or /admin/*), when public pages may have changed and the edge
 * cache should be purged best-effort in this colo.
 */
export function isAdminMutationRequest(
  request: Request,
  response: Response,
): boolean {
  if (request.method !== "POST") return false;
  if (response.status < 200 || response.status >= 400) return false;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (url.hostname.toLowerCase() === ADMIN_HOST) return true;
  return url.pathname === "/admin" || url.pathname.startsWith("/admin/");
}
