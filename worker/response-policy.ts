const PRODUCTION_HOSTS = new Set(["lumeo.in", "www.lumeo.in", "admin.lumeo.in"]);

// Phase 1 CSP is report-only: it cannot block anything. The policy mirrors
// the app's actual browser needs (same-origin by design; third-party script
// origins are cdn.jsdelivr.net for zetaHelper.js and
// static.cloudflareinsights.com for the Cloudflare Web Analytics beacon the
// zone injects, plus Supabase for the admin browser client/Realtime and
// cloudflareinsights.com for the beacon's RUM posts). blob:/data: cover
// PDF/OCR previews, downloads and embedded fonts; 'wasm-unsafe-eval' covers
// soffice/tesseract/harfbuzz WASM; 'unsafe-eval' is required by the
// Emscripten soffice.js office runtime, which also imports a data: module
// (proven by production certification report-only violations, 2026-12-21/22)
// and must be revisited before any
// enforcement; 'unsafe-inline' covers framework hydration, JSON-LD and
// React inline styles until a nonce/hash phase. No report-uri/report-to:
// there is no existing safe collector, and a new unauthenticated endpoint
// would be an abuse/quota surface. Violations surface in the visitor's own
// console for origin discovery before any enforcement decision.
export const CONTENT_SECURITY_POLICY_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' blob: data: https://cdn.jsdelivr.net https://static.cloudflareinsights.com 'wasm-unsafe-eval' 'unsafe-eval' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' blob: data:",
  "connect-src 'self' blob: data: https://*.supabase.co wss://*.supabase.co https://cloudflareinsights.com",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-src 'self' blob:",
  "media-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
].join("; ");

function requiresCrossOriginIsolation(request: Request): boolean {
  const pathname = new URL(request.url).pathname;
  return (
    pathname === "/pdf/word-to-pdf" ||
    pathname.startsWith("/pdf/word-to-pdf/")
  );
}

export function isProductionRequest(request: Request): boolean {
  return PRODUCTION_HOSTS.has(new URL(request.url).hostname.toLowerCase());
}

function isReactServerComponentResponse(
  request: Request,
  response: Response,
): boolean {
  if (request.headers.get("rsc") === "1") return true;
  return response.headers
    .get("content-type")
    ?.toLowerCase()
    .includes("text/x-component") ?? false;
}

function appendVary(headers: Headers, values: string[]): void {
  const current = (headers.get("vary") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const normalized = new Set(current.map((value) => value.toLowerCase()));

  for (const value of values) {
    if (!normalized.has(value.toLowerCase())) {
      current.push(value);
      normalized.add(value.toLowerCase());
    }
  }

  headers.set("Vary", current.join(", "));
}

export function withProductionSecurityHeaders(
  request: Request,
  response: Response,
): Response {
  if (!isProductionRequest(request)) return response;

  const headers = new Headers(response.headers);
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Strict-Transport-Security", "max-age=31536000");
  headers.set(
    "Content-Security-Policy-Report-Only",
    CONTENT_SECURITY_POLICY_REPORT_ONLY,
  );

  // Admin surface is never indexed, on either host.
  const requestUrl = new URL(request.url);
  if (
    requestUrl.hostname.toLowerCase() === "admin.lumeo.in" ||
    requestUrl.pathname === "/admin" ||
    requestUrl.pathname.startsWith("/admin/")
  ) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  // React #412 in the current React line decodes to "Connection closed.".
  // Partial/stale RSC payloads must never be replayed across navigation
  // variants. Keep Flight responses private/no-store and preserve the routing
  // headers in Vary so an edge/cache layer cannot mix prefetch and navigation
  // payloads.
  if (isReactServerComponentResponse(request, response)) {
    headers.set(
      "Cache-Control",
      "private, no-store, max-age=0, must-revalidate",
    );
    appendVary(headers, [
      "RSC",
      "Next-Router-State-Tree",
      "Next-Router-Prefetch",
      "Next-Router-Segment-Prefetch",
    ]);
  }

  if (requiresCrossOriginIsolation(request)) {
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
