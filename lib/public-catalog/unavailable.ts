import type { PublicPdfTool } from "@/lib/public-catalog/types";

// Honest copy for the catalog-error state. It says availability could not be
// verified -- it does not claim planned maintenance, and it does not promise
// a recovery time nobody knows.
export const CATALOG_UNAVAILABLE_MESSAGE =
  "Tool availability can't be verified right now. Please try again shortly.";

// Fail-closed transform for the catalog error path (Admin Batch A2, P0).
//
// When the admin-controlled catalog cannot be read, the previous fallback
// presented every registry tool as enabled/active, so a tool an admin had
// disabled, hidden, or put into maintenance became publicly usable again --
// and that result was cached for 24 hours. Availability truth lives in the
// catalog; without it, no tool may be presented as usable. Every tool stays
// listed (discoverable) with an honest unavailable state instead of silently
// vanishing, and resolveEffectivePublicToolState() then blocks direct routes
// and renders tiles non-actionable. Merge (locked) and Split (protected)
// get no exemption: locked/protected governs code changes, not admin
// availability control.
export function markCatalogUnavailable(tools: PublicPdfTool[]): PublicPdfTool[] {
  return tools.map((tool) => ({
    ...tool,
    status: "maintenance" as const,
    // isEnabled stays true on purpose: disabled/hidden resolves to
    // non-discoverable, which would silently empty the directory. The
    // maintenance status is what makes the tool unusable-but-listed.
    isEnabled: true,
    maintenanceMessage: CATALOG_UNAVAILABLE_MESSAGE,
  }));
}
