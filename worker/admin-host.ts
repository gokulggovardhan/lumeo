// Admin subdomain routing (owner-confirmed 2026-12-23): admin.lumeo.in is
// served by the same lumeo-app Worker. The root opens the Admin Console
// directly (internal rewrite to /admin, which itself sends signed-out
// visitors to /admin/login — no redirect loop). Only the Admin surface
// and static assets are served on this host; public pages redirect to
// the canonical apex. Apex/www /admin* redirects to the subdomain
// (subdomain root/login proven live 2026-12-24 before this shipped).
export const ADMIN_HOST = "admin.lumeo.in";

export type AdminHostAction =
  | { type: "rewrite"; pathname: string }
  | { type: "redirect"; url: string }
  | null;

function isStaticAssetPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/brand/")
  ) {
    return true;
  }
  const lastSegment = pathname.split("/").at(-1) ?? "";
  return lastSegment.includes(".");
}

export function adminHostAction(requestUrl: string): AdminHostAction {
  const url = new URL(requestUrl);
  const host = url.hostname.toLowerCase();
  if (host === "lumeo.in" || host === "www.lumeo.in") {
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      url.protocol = "https:";
      url.hostname = ADMIN_HOST;
      url.port = "";
      return { type: "redirect", url: url.toString() };
    }
    return null;
  }
  if (host !== ADMIN_HOST) return null;

  const { pathname } = url;
  if (pathname === "/") {
    return { type: "rewrite", pathname: "/admin" };
  }
  if (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/build-info" ||
    isStaticAssetPath(pathname)
  ) {
    return null;
  }

  url.protocol = "https:";
  url.hostname = "lumeo.in";
  url.port = "";
  return { type: "redirect", url: url.toString() };
}

export function isAdminHost(requestUrl: string): boolean {
  return new URL(requestUrl).hostname.toLowerCase() === ADMIN_HOST;
}
