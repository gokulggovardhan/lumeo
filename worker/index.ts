import handler from "vinext/server/fetch-handler";
import { canonicalRedirectUrl } from "./canonical-routing";
import { adminHostAction } from "./admin-host";
import { withProductionSecurityHeaders } from "./response-policy";
import { maybeHandleOfficeRuntimeRequest } from "./office-runtime";
import { checkRateLimit, type RateLimitEnv } from "./rate-limit";
import {
  handlePublicEdgeCache,
  isAdminMutationRequest,
  purgePublicEdgeCache,
  withBoundedPublicHtmlCacheControl,
} from "./public-html-cache";

type FetchArgs = Parameters<typeof handler.fetch>;

const worker = {
  async fetch(...args: FetchArgs) {
    let request = args[0];
    const originalRequest = request;
    const ctx = args[2] as unknown as
      | { waitUntil?: (promise: Promise<unknown>) => void }
      | undefined;
    const waitUntil = ctx?.waitUntil?.bind(ctx);
    const redirectUrl = canonicalRedirectUrl(
      request.url,
      request.headers.get("x-forwarded-proto"),
    );

    if (redirectUrl) {
      return withProductionSecurityHeaders(
        request,
        Response.redirect(redirectUrl, 308),
      );
    }

    // admin.lumeo.in (same Worker): root rewrites to /admin, public
    // paths redirect to the apex. Apex /admin is untouched here; its
    // redirect to the subdomain ships only after the subdomain is proven.
    const adminAction = adminHostAction(request.url);
    if (adminAction?.type === "redirect") {
      return withProductionSecurityHeaders(
        request,
        Response.redirect(adminAction.url, 308),
      );
    }
    if (adminAction?.type === "rewrite") {
      request = new Request(
        new URL(adminAction.pathname, request.url).toString(),
        request,
      );
      args[0] = request;
    }

    const rateLimited = await checkRateLimit(
      request,
      args[1] as RateLimitEnv | undefined,
    );
    if (rateLimited) {
      return withProductionSecurityHeaders(request, rateLimited);
    }

    const officeRuntimeResponse = await maybeHandleOfficeRuntimeRequest(request);
    if (officeRuntimeResponse) return officeRuntimeResponse;

    // Error 1102 Batch 1 (owner-approved 2027-01-01): Workers Free
    // permits only 10 ms of CPU per request, and repeated uncached
    // public SSR can exceed that ceiling under parallel load. The
    // bounded public edge cache (worker/public-html-cache.ts) serves
    // allowlisted public HTML/JSON with 60 s fresh +
    // stale-while-revalidate 300 s, keyed by build SHA so deploys
    // purge by rotation. Admin/API/RSC/cookie requests never enter
    // it. Security headers are applied inside render(), so stored
    // copies already carry them; applying them again on serve sets
    // (never duplicates) each header.
    const render = async () =>
      withProductionSecurityHeaders(request, await handler.fetch(...args));

    const cachedResponse = await handlePublicEdgeCache(request, render, {
      waitUntil,
    });
    if (cachedResponse) {
      return withProductionSecurityHeaders(
        request,
        withBoundedPublicHtmlCacheControl(request, cachedResponse),
      );
    }

    // Bypassed renders (HEAD/cookie/RSC/query) still get a bounded
    // Cache-Control so vinext's one-year ISR header never leaks.
    const response = withBoundedPublicHtmlCacheControl(
      request,
      await render(),
    );

    // After a successful admin mutation, best-effort purge the
    // public allowlist keys in this colo; other colos are bounded
    // by the 60 s fresh TTL (approved propagation window).
    if (isAdminMutationRequest(originalRequest, response) && waitUntil) {
      waitUntil(purgePublicEdgeCache({ waitUntil }).catch(() => 0));
    }

    return response;
  },
};

export default worker;
