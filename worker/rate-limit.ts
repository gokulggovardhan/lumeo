// Layered rate limiting, layer 2 (Worker binding). Layer 1 is the single
// Cloudflare Free zone rate-limit rule (owner dashboard gate, see audit).
// Layer 3 stays in Supabase RPCs (per-actor + global ingest caps).
//
// Identity: Cloudflare's cf-connecting-ip ONLY. Client-supplied
// x-forwarded-for / x-real-ip are never trusted for limiting decisions.
// The binding counter is platform-native (no KV writes), approximate and
// per-location by design: it sheds abuse bursts, it is not accounting.
// Tool pages and document processing are never limited here.

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface RateLimitEnv {
  // CI-only escape hatch, set solely via `wrangler dev --var` in the Admin
  // e2e workflow step. Never set in production wrangler config/vars.
  LUMEO_ADMIN_E2E_RATE_LIMIT_BYPASS?: string;
  RL_ADMIN_LOGIN?: RateLimitBinding;
  RL_FEEDBACK?: RateLimitBinding;
  RL_ERROR_REPORT?: RateLimitBinding;
  RL_ANALYTICS?: RateLimitBinding;
  RL_API_GLOBAL?: RateLimitBinding;
}

interface RouteRule {
  // Exclude the CI bypass flag: a rule binding is always a limiter binding.
  binding: Exclude<keyof RateLimitEnv, "LUMEO_ADMIN_E2E_RATE_LIMIT_BYPASS">;
  retryAfterSeconds: number;
  message: string;
}

// POST-only sensitive routes. Limits live in wrangler.jsonc (period 60s):
// login 10, feedback 5, error-report 30, analytics 180, api-global 600.
const ROUTE_RULES: Record<string, RouteRule> = {
  "/admin/login": {
    binding: "RL_ADMIN_LOGIN",
    retryAfterSeconds: 60,
    message: "Too many sign-in attempts. Please wait a minute and try again.",
  },
  "/api/feedback": {
    binding: "RL_FEEDBACK",
    retryAfterSeconds: 60,
    message: "Too many messages. Please wait a minute and try again.",
  },
  "/api/error-report": {
    binding: "RL_ERROR_REPORT",
    retryAfterSeconds: 60,
    message: "Too many error reports. Please try again later.",
  },
  "/api/analytics": {
    binding: "RL_ANALYTICS",
    retryAfterSeconds: 60,
    message: "Too many requests. Please try again later.",
  },
};

export function rateLimitRuleFor(
  method: string,
  pathname: string,
): RouteRule | null {
  if (method !== "POST") return null;
  // Normalise a single trailing slash so /admin/login/ cannot bypass.
  const normalised =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  return ROUTE_RULES[normalised] ?? null;
}

/**
 * Admin e2e runs 15 real sign-ins (5 per browser project) against the local
 * Worker inside one fixed 60s window, so the production login limit
 * (10/60s per IP) sheds the 11th+ sign-in whenever the Chromium projects
 * finish inside one clock minute — the WebKit project then times out on
 * /admin/login. Mirror the catalog-fixture pattern: bypass ONLY the
 * admin-login rule, ONLY with the explicit opt-in flag, and ONLY on a
 * loopback host, so production (lumeo.in) can never bypass even if the
 * flag were set there by mistake. All other rules stay enforced.
 */
export function adminLoginE2eBypassEnabled(
  request: Request,
  env: RateLimitEnv | undefined,
): boolean {
  if (env?.LUMEO_ADMIN_E2E_RATE_LIMIT_BYPASS !== "1") return false;
  const hostname = new URL(request.url).hostname;
  return (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "[::1]"
  );
}

export function connectingIp(request: Request): string | null {
  const ip = request.headers.get("cf-connecting-ip")?.trim();
  return ip ? ip : null;
}

function tooManyRequests(rule: RouteRule): Response {
  return Response.json(
    { ok: false, message: rule.message },
    {
      status: 429,
      headers: {
        "Retry-After": String(rule.retryAfterSeconds),
        "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      },
    },
  );
}

/**
 * Returns a 429 response when the request must be shed, else null.
 * Fail-open only when the binding is absent (local dev / preview without
 * bindings) or the platform limiter errors: availability of essential
 * anonymous tools outranks approximate abuse shedding, and layer 3
 * (Supabase RPC caps) still applies downstream.
 */
export async function checkRateLimit(
  request: Request,
  env: RateLimitEnv | undefined,
): Promise<Response | null> {
  const pathname = new URL(request.url).pathname;
  const rule = rateLimitRuleFor(request.method, pathname);
  if (rule?.binding === "RL_ADMIN_LOGIN" && adminLoginE2eBypassEnabled(request, env)) {
    return null;
  }
  const ip = connectingIp(request);
  if (!ip || !env) return null;

  try {
    if (rule) {
      const binding = env[rule.binding];
      if (binding) {
        const { success } = await binding.limit({
          key: `${pathname}:${ip}`,
        });
        if (!success) return tooManyRequests(rule);
      }
    }
    // Global per-IP shed for API writes only; page/tool GETs untouched.
    if (request.method === "POST" && pathname.startsWith("/api/")) {
      const global = env.RL_API_GLOBAL;
      if (global) {
        const { success } = await global.limit({ key: `api:${ip}` });
        if (!success) {
          return tooManyRequests({
            binding: "RL_API_GLOBAL",
            retryAfterSeconds: 60,
            message: "Too many requests. Please wait a minute and try again.",
          });
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}
