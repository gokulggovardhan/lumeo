import { NextResponse } from "next/server";
import { readPublicRpc } from "@/lib/public-site/read-public-rpc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const items = await readPublicRpc("get_public_announcements");
  if (items === null) {
    // Upstream read failed: never public-cache the error-empty response,
    // or a transient outage would hide announcements for the cache TTL.
    return NextResponse.json([], {
      headers: { "Cache-Control": "no-store" },
    });
  }
  return NextResponse.json(
    Array.isArray(items) ? items : [],
    {
      headers: {
        "Cache-Control":
          "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
