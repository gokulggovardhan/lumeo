import assert from "node:assert/strict";
import test from "node:test";

import {
  CONTENT_SECURITY_POLICY_REPORT_ONLY,
  withProductionSecurityHeaders,
} from "../worker/response-policy.ts";

test("adds baseline security headers on production responses without changing cache policy", () => {
  const request = new Request("https://lumeo.in/pdf/edit");
  const source = new Response("ok", {
    status: 200,
    headers: { "Cache-Control": "private, no-store" },
  });

  const response = withProductionSecurityHeaders(request, source);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(
    response.headers.get("strict-transport-security"),
    "max-age=31536000",
  );
  assert.equal(
    response.headers.get("content-security-policy-report-only"),
    CONTENT_SECURITY_POLICY_REPORT_ONLY,
  );
  assert.equal(response.headers.get("content-security-policy"), null);
});

test("CSP phase 1 is report-only with the app's actual origins and no collector", () => {
  const policy = CONTENT_SECURITY_POLICY_REPORT_ONLY;

  for (const directive of [
    "default-src 'self'",
    "script-src 'self' blob: data: https://cdn.jsdelivr.net https://static.cloudflareinsights.com 'wasm-unsafe-eval' 'unsafe-eval' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' blob: data:",
    "connect-src 'self' blob: data: https://*.supabase.co wss://*.supabase.co https://cloudflareinsights.com",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "media-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
  ]) {
    assert.ok(policy.includes(directive), `missing directive: ${directive}`);
  }

  // 'unsafe-eval' is present only because the Emscripten soffice.js office
  // runtime requires it (production certification report-only violations
  // 2026-12-21); it must be revisited before enforcement. No wildcard
  // source, no cleartext origin, no report collector endpoint in phase 1.
  assert.ok(policy.includes("'unsafe-eval'"));
  assert.doesNotMatch(policy, /(^|[\s;])\*([\s;]|$)/);
  assert.ok(!policy.includes("http:"));
  assert.ok(!policy.includes("report-uri"));
  assert.ok(!policy.includes("report-to"));
  assert.ok(!policy.includes("upgrade-insecure-requests"));
});

test("leaves local development responses untouched", () => {
  const request = new Request("http://127.0.0.1:3001/pdf/edit");
  const source = new Response("ok");
  const response = withProductionSecurityHeaders(request, source);

  assert.equal(response, source);
  assert.equal(response.headers.get("x-frame-options"), null);
  assert.equal(response.headers.get("content-security-policy-report-only"), null);
  assert.equal(response.headers.get("content-security-policy"), null);
});


test("adds cross-origin isolation headers to production Word to PDF", () => {
  const request = new Request("https://lumeo.in/pdf/word-to-pdf");
  const response = withProductionSecurityHeaders(request, new Response("ok"));

  assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(
    response.headers.get("cross-origin-embedder-policy"),
    "require-corp",
  );
});

test("does not force cross-origin isolation onto unrelated production tools", () => {
  const request = new Request("https://lumeo.in/pdf/pdf-to-word");
  const response = withProductionSecurityHeaders(request, new Response("ok"));

  assert.equal(response.headers.get("cross-origin-opener-policy"), null);
  assert.equal(response.headers.get("cross-origin-embedder-policy"), null);
});


test("production RSC responses are non-cacheable and vary by navigation headers", () => {
  const request = new Request("https://lumeo.in/", {
    headers: {
      RSC: "1",
      "Next-Router-Prefetch": "1",
    },
  });
  const source = new Response("flight", {
    headers: {
      "Content-Type": "text/x-component",
      "Cache-Control": "public, s-maxage=300",
      Vary: "Accept-Encoding",
    },
  });

  const response = withProductionSecurityHeaders(request, source);

  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store, max-age=0, must-revalidate",
  );
  const vary = response.headers.get("vary") ?? "";
  for (const value of [
    "Accept-Encoding",
    "RSC",
    "Next-Router-State-Tree",
    "Next-Router-Prefetch",
    "Next-Router-Segment-Prefetch",
  ]) {
    assert.match(vary, new RegExp(value, "i"));
  }
});

test("admin subdomain and apex /admin carry noindex with production headers", () => {
  for (const url of [
    "https://admin.lumeo.in/",
    "https://admin.lumeo.in/admin/login",
    "https://lumeo.in/admin",
  ]) {
    const response = withProductionSecurityHeaders(
      new Request(url),
      new Response("ok"),
    );
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow", url);
    assert.equal(response.headers.get("x-frame-options"), "DENY", url);
    assert.equal(
      response.headers.get("strict-transport-security"),
      "max-age=31536000",
      url,
    );
  }
  const publicResponse = withProductionSecurityHeaders(
    new Request("https://lumeo.in/pdf/merge"),
    new Response("ok"),
  );
  assert.equal(publicResponse.headers.get("x-robots-tag"), null);
});
