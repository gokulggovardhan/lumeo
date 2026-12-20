import "server-only";

import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { withPublicSocialImages } from "@/lib/public-site/metadata";

type SeoOverride = {
  title: string;
  description: string;
  canonicalPath: string | null;
  robotsIndex: boolean;
  robotsFollow: boolean;
  openGraphTitle: string | null;
  openGraphDescription: string | null;
};

function parseSeoOverride(value: unknown): SeoOverride | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.title !== "string" || typeof record.description !== "string") return null;
  return {
    title: record.title,
    description: record.description,
    canonicalPath: typeof record.canonical_path === "string" ? record.canonical_path : null,
    robotsIndex: record.robots_index !== false,
    robotsFollow: record.robots_follow !== false,
    openGraphTitle: typeof record.open_graph_title === "string" ? record.open_graph_title : null,
    openGraphDescription: typeof record.open_graph_description === "string" ? record.open_graph_description : null,
  };
}

// Public SEO overrides do not require a session. Avoid creating a cookie-aware
// SSR client for every page's metadata: the unnecessary cookies() dependency
// forces dynamic rendering, and the network RPC delays text-first LCP on
// public pages. 24-hour revalidate (2026-12-20 KV limits incident: per-route
// keys at 300s rewrote KV up to 288x/day/route); admin SEO save/delete calls
// updateTag("public-seo-setting") so changes are still instant.
//
// Fail-closed cache contract (Admin Batch A2, P0): only a successful lookup
// may enter the cache -- including a successful "no override configured"
// null. A failed lookup throws inside unstable_cache (storing nothing) and
// is handled outside it for that request only; previously an error returned
// the same null as "no override", so a momentary failure silently dropped
// admin SEO overrides (including robots noindex) for up to 24 hours.
const readCachedPublicSeoOverride = unstable_cache(
  async (route: string): Promise<SeoOverride | null> => {
    const { url, publishableKey } = getSupabaseEnv();
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await client.rpc("get_public_seo_setting", { p_route: route });
    if (error) throw new Error(`public seo override unavailable: ${error.message}`);
    if (data === null || data === undefined) return null;
    const override = parseSeoOverride(data);
    if (!override) throw new Error("public seo override unavailable: malformed override row");
    return override;
  },
  ["lumeo-public-seo-override"],
  { revalidate: 86400, tags: ["public-seo-setting"] },
);

// Request-scoped wrapper: an outage costs at most one SEO RPC per render and
// zero KV puts, and the next request retries instead of serving a cached
// error. Default metadata is served for the failed request only.
const readPublicSeoOverride = cache(
  async (route: string): Promise<SeoOverride | null> => {
    try {
      return await readCachedPublicSeoOverride(route);
    } catch (err) {
      console.warn(
        "Lumeo public SEO override unavailable; serving default metadata.",
        err instanceof Error ? err.message : String(err),
      );
      return null;
    }
  },
);

// Any failed/unconfigured public lookup falls back to the existing safe
// metadata. Never cache an authenticated or user-specific SEO response.
export async function withSeoOverride(route: string, defaultMetadata: Metadata): Promise<Metadata> {
  const fallbackMetadata = withPublicSocialImages(defaultMetadata);
  const override = await readPublicSeoOverride(route);
  if (!override) return fallbackMetadata;

  try {
    return {
      ...fallbackMetadata,
      title: override.title,
      description: override.description,
      alternates: {
        ...fallbackMetadata.alternates,
        canonical: override.canonicalPath ?? fallbackMetadata.alternates?.canonical,
      },
      robots: {
        index: override.robotsIndex,
        follow: override.robotsFollow,
      },
      openGraph: {
        ...fallbackMetadata.openGraph,
        title: override.openGraphTitle ?? fallbackMetadata.openGraph?.title,
        description: override.openGraphDescription ?? fallbackMetadata.openGraph?.description,
      },
    };
  } catch {
    return fallbackMetadata;
  }
}
