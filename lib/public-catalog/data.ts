import "server-only";

import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { getSupabaseEnv } from "@/lib/supabase/env";
import {
  getFixtureHomepageTools,
  getFixturePublicCatalog,
  getUnavailableHomepageTools,
  getUnavailablePublicCatalog,
  groupPublicTools,
} from "@/lib/public-catalog/fallback";
import type {
  PublicCatalogResult,
  PublicHomepageTool,
  PublicPdfTool,
  PublicToolStatus,
} from "@/lib/public-catalog/types";

type PublicCatalogRow = {
  tool_slug?: unknown;
  tool_name?: unknown;
  short_description?: unknown;
  route?: unknown;
  icon_key?: unknown;
  status?: unknown;
  is_enabled?: unknown;
  maintenance_message?: unknown;
  category_slug?: unknown;
  category_name?: unknown;
  category_description?: unknown;
  category_sort_order?: unknown;
  tool_sort_order?: unknown;
};

type HomepageToolRow = {
  slot_number?: unknown;
  tool_slug?: unknown;
  tool_name?: unknown;
  short_description?: unknown;
  route?: unknown;
  icon_key?: unknown;
  status?: unknown;
};

function asString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asStatus(value: unknown): PublicToolStatus | null {
  return value === "active" ||
    value === "beta" ||
    value === "coming_soon" ||
    value === "hidden" ||
    value === "maintenance"
    ? value
    : null;
}

function asNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function mapCatalogRow(row: PublicCatalogRow): PublicPdfTool | null {
  const toolSlug = asString(row.tool_slug);
  const toolName = asString(row.tool_name);
  const shortDescription = asString(row.short_description);
  const route = asString(row.route);
  const iconKey = asString(row.icon_key);
  const status = asStatus(row.status);

  if (!toolSlug || !toolName || !shortDescription || !route || !iconKey || !status || !route.startsWith("/")) {
    return null;
  }

  return {
    toolSlug,
    toolName,
    shortDescription,
    route,
    iconKey,
    status,
    isEnabled: row.is_enabled !== false,
    maintenanceMessage: asString(row.maintenance_message),
    categorySlug: asString(row.category_slug),
    categoryName: asString(row.category_name) ?? "PDF Tools",
    categoryDescription: asString(row.category_description),
    categorySortOrder: asNumber(row.category_sort_order, 9999),
    toolSortOrder: asNumber(row.tool_sort_order, 9999),
  };
}

function mapHomepageRow(row: HomepageToolRow): PublicHomepageTool | null {
  const slotNumber = asNumber(row.slot_number, 0);
  const toolSlug = asString(row.tool_slug);
  const toolName = asString(row.tool_name);
  const shortDescription = asString(row.short_description);
  const route = asString(row.route);
  const iconKey = asString(row.icon_key);
  const status = asStatus(row.status);

  if (slotNumber < 1 || slotNumber > 5 || !toolSlug || !toolName || !shortDescription || !route || !iconKey || !status || !route.startsWith("/")) {
    return null;
  }

  return { slotNumber, toolSlug, toolName, shortDescription, route, iconKey, status };
}

// Plain, cookie-free client for the two unstable_cache-wrapped reads below.
// The cookie-aware client in lib/supabase/server.ts calls next/headers'
// cookies() -- a Dynamic API -- which this Next.js version rejects when
// invoked from inside a function wrapped by unstable_cache(), throwing
// "Route ... used cookies() inside a function cached with unstable_cache()".
// That exception was landing in the catch block below on every request,
// silently failing every catalog read. Neither RPC needs a
// user session (both are public, anon-key-readable), so a plain client
// sidesteps the restriction entirely instead of working around it.
function createPublicCatalogClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createClient(url, publishableKey);
}

// Fail-closed cache contract (Admin Batch A2, P0): the two fetchers below
// run INSIDE unstable_cache, so they must only ever return a successful,
// admin-controlled result. Every failure throws -- a thrown error stores
// nothing in the data cache, while a returned fallback/null would be cached
// for the full 24 hours. The exported getters catch outside the cache and
// serve the honest unavailable state for that request only, so the next
// request retries the catalog and recovery is immediate once it is healthy.
async function fetchPublicPdfCatalog(): Promise<PublicCatalogResult> {
  const supabase = createPublicCatalogClient();
  const { data, error } = await supabase.rpc("get_public_pdf_catalog");
  if (error || !Array.isArray(data)) {
    throw new Error(
      `public catalog unavailable: ${error?.message ?? "unexpected response shape"}`,
    );
  }

  const tools = (data as PublicCatalogRow[])
    .map(mapCatalogRow)
    .filter((tool): tool is PublicPdfTool => Boolean(tool));

  // The RPC returns every seeded tool across all statuses/enabled states, so
  // zero mappable rows means breakage, not an admin emptying the catalog.
  // (A partially mappable result is safe as-is: dropped slugs resolve to
  // hidden/unusable in resolveEffectivePublicToolState.)
  if (tools.length === 0) {
    throw new Error("public catalog unavailable: rpc returned 0 mappable rows");
  }
  if (tools.length < data.length) {
    console.warn(
      "Lumeo public catalog dropped unmappable rows.",
      `${data.length - tools.length} of ${data.length}`,
    );
  }

  return {
    tools,
    categories: groupPublicTools(tools),
    source: "supabase",
  };
}

async function fetchPublicHomepageTools(): Promise<PublicHomepageTool[]> {
  const supabase = createPublicCatalogClient();
  const { data, error } = await supabase.rpc("get_public_homepage_tools");
  if (error || !Array.isArray(data)) {
    throw new Error(
      `public homepage tools unavailable: ${error?.message ?? "unexpected response shape"}`,
    );
  }

  // The RPC only returns enabled active/beta/coming-soon slot tools, so a
  // short list is the truthful result of an admin disabling a slot tool --
  // return it as-is instead of resurrecting the missing slot from a static
  // fallback. Zero rows likewise means no slot is currently eligible.
  return (data as HomepageToolRow[])
    .map(mapHomepageRow)
    .filter((tool): tool is PublicHomepageTool => Boolean(tool))
    .sort((a, b) => a.slotNumber - b.slotNumber)
    .slice(0, 5);
}

// 24-hour revalidate (2026-12-20 KV limits incident): the previous 300s
// cadence rewrote ~30 VINEXT_KV_CACHE keys up to 288x/day each and exceeded
// the Cloudflare free-tier 1,000 KV puts/day. Freshness no longer depends
// on the timer: admin tool saves call updateTag("public-pdf-catalog") and
// updateTag("public-homepage-tools") for instant read-your-own-writes.
// Only successful results enter this cache (see the fail-closed contract
// above), so the error path costs zero KV puts.
const getCachedPublicPdfCatalog = unstable_cache(fetchPublicPdfCatalog, ["lumeo-public-pdf-catalog"], {
  revalidate: 86400,
  tags: ["public-pdf-catalog"],
});

const getCachedPublicHomepageTools = unstable_cache(fetchPublicHomepageTools, ["lumeo-public-homepage-tools"], {
  revalidate: 86400,
  tags: ["public-homepage-tools"],
});

// CI fixture gate: several CI jobs (conversion corpus, HEIC gate, Edit
// runtime comparison) run a local server with no Supabase catalog, where
// fail-closed correctly blocks every tool page and the jobs cannot exercise
// the tools they exist to validate. The fixture catalog is served only with
// an explicit opt-in flag AND (non-production NODE_ENV OR a CI runner), so
// production fail-closed behaviour cannot be bypassed by the flag alone:
// the production Worker is NODE_ENV=production and never has CI set, and
// production never sets this flag.
const catalogFixtureEnabled =
  process.env.LUMEO_CATALOG_FIXTURE === "1" &&
  (process.env.NODE_ENV !== "production" ||
    process.env.CI === "true" ||
    process.env.CI === "1");

// React cache() dedupes within one request render (nav, launcher, explorer
// and the route gate all read the catalog), so an outage costs at most one
// catalog RPC per page render -- never a KV write, and never a cached error.
export const getPublicPdfCatalog = cache(
  async (): Promise<PublicCatalogResult> => {
    if (catalogFixtureEnabled) return getFixturePublicCatalog();
    try {
      return await getCachedPublicPdfCatalog();
    } catch (err) {
      console.warn(
        "Lumeo public catalog unavailable; serving fail-closed state.",
        err instanceof Error ? err.message : String(err),
      );
      return getUnavailablePublicCatalog();
    }
  },
);

export const getPublicHomepageTools = cache(
  async (): Promise<PublicHomepageTool[]> => {
    if (catalogFixtureEnabled) return getFixtureHomepageTools();
    try {
      return await getCachedPublicHomepageTools();
    } catch (err) {
      console.warn(
        "Lumeo homepage tools unavailable; serving fail-closed state.",
        err instanceof Error ? err.message : String(err),
      );
      return getUnavailableHomepageTools();
    }
  },
);
