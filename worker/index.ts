import handler from "vinext/server/fetch-handler";
import { canonicalRedirectUrl } from "./canonical-routing";
import { adminHostAction } from "./admin-host";
import { withProductionSecurityHeaders } from "./response-policy";
import { maybeHandleOfficeRuntimeRequest } from "./office-runtime";
import { checkRateLimit, type RateLimitEnv } from "./rate-limit";

type FetchArgs = Parameters<typeof handler.fetch>;

const worker = {
  async fetch(...args: FetchArgs) {
    const request = args[0];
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
    const effectiveRequest =
      adminAction?.type === "rewrite"
        ? new Request(
            new URL(adminAction.pathname, request.url).toString(),
            request,
          )
        : request;

    const rateLimited = await checkRateLimit(
      effectiveRequest,
      args[1] as RateLimitEnv | undefined,
    );
    if (rateLimited) {
      return withProductionSecurityHeaders(effectiveRequest, rateLimited);
    }

    const officeRuntimeResponse = await maybeHandleOfficeRuntimeRequest(effectiveRequest);
    if (officeRuntimeResponse) return officeRuntimeResponse;

    // Workers Free permits only 10 ms of CPU per request. Repeated public
    // SSR can exceed that ceiling on cold or busy isolates. Cache O    // Serve document HTML directly. Lumeo's release-freshness contract
    // forbids CF-Cache-Status HIT for these pages, and browser document
    // sessions must never be replayed from the edge.
    const response = await handler.fetch(effectiveRequest, args[1], args[2]);
    return withProductionSecurityHeaders(effectiveRequest, response);
  },
};

export default worker;
