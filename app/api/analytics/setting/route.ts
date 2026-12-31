import { NextResponse } from "next/server";
import { readPublicRpc } from "@/lib/public-site/read-public-rpc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const enabled = await readPublicRpc("get_public_analytics_setting");
  if (enabled === null) {
    // Upstream read failed: fail closed (analytics off) and never
    // public-cache the error response, or a transient outage would
    // pin analytics off for the cache TTL.
    return NextResponse.json(
      { enabled: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  // Public, non-sensitive setting: bounded public caching (60 s
  // fresh + stale-while-revalidate) so pageviews do not each run a
  // Worker + RPC round trip (Error 1102 Batch 1).
  return NextResponse.json(
    { enabled: enabled === true },
    {
      headers: {
        "Cache-Control":
          "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
