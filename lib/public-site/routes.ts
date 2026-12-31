import { ROUTE_TOOLS, STATIC_PUBLIC_ROUTES } from "../tools/registry.ts";

export type PublicRouteConfig = {
  path: string;
  changeFrequency: "weekly" | "monthly";
  priority: number;
  /**
   * Source-controlled ISO calendar date for a known meaningful page change.
   * Omit this when the page's last meaningful change is not known reliably.
   */
  lastModified?: `${number}-${number}-${number}`;
};

/**
 * Canonical public-route registry for sitemap generation and Admin SEO
 * coverage. Signature Registry Phase 1a: tool routes derive from
 * lib/tools/registry.ts and non-tool routes from STATIC_PUBLIC_ROUTES
 * there, merged in the historical order with identical values
 * (golden-checked in tests/tool-registry-equivalence.test.ts).
 */
export const PUBLIC_ROUTE_CONFIG: readonly PublicRouteConfig[] = [
  ...ROUTE_TOOLS.map((entry) => ({
    path: entry.route ?? "",
    changeFrequency: entry.sitemap?.changeFrequency ?? ("monthly" as const),
    priority: entry.sitemap?.priority ?? 0.8,
    ...(entry.sitemap?.lastModified
      ? { lastModified: entry.sitemap.lastModified as `${number}-${number}-${number}` }
      : {}),
    routeOrder: entry.routeOrder ?? 0,
  })),
  ...STATIC_PUBLIC_ROUTES.map((route) => ({
    path: route.path,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
    ...(route.lastModified
      ? { lastModified: route.lastModified as `${number}-${number}-${number}` }
      : {}),
    routeOrder: route.routeOrder,
  })),
]
  .sort((a, b) => a.routeOrder - b.routeOrder)
  .map((route) => ({
    path: route.path,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
    ...(route.lastModified ? { lastModified: route.lastModified } : {}),
  }));

export const PUBLIC_ROUTE_PATHS: readonly string[] = PUBLIC_ROUTE_CONFIG.map((route) => route.path);
