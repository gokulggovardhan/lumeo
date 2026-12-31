// lib/tools/catalog.ts
//
// Derived view of the Signature Registry (lib/tools/registry.ts, Phase 1a):
// the dual-named Lumeo tool model -- a small set of deep branded tools, each
// bundling many actions. Tool identity, labels, routes, aliases and the
// on-browser processing contract live in the registry; this module keeps
// the historical LumeoTool/ToolAction shapes for existing consumers
// (resolve.ts DB overlay, discovery) with identical values, proven by
// tests/tool-registry-equivalence.test.ts.

import type { PublicToolStatus } from "@/lib/public-catalog/types";
import {
  BRAND_GROUPS,
  TOOL_REGISTRY,
  type ToolAvailability,
  type ToolDiscoveryCategory,
  type ToolGlyphName,
  type ToolProcessing,
} from "./registry.ts";

export type { ToolAvailability, ToolDiscoveryCategory, ToolGlyphName, ToolProcessing };
export { DISCOVERY_CATEGORY_LABEL, PROCESSING_LABEL } from "./registry.ts";

export type ToolAction = {
  label: string;
  slug: string;
  route?: string;
  live: boolean;
  processing?: ToolProcessing;
  searchAliases?: string[];
  // Populated by resolveLumeoTools() when the admin-controlled DB row says
  // this action isn't live right now -- undefined in the static catalog.
  dbStatus?: PublicToolStatus;
  maintenanceMessage?: string | null;
};

export type LumeoTool = {
  key: ToolGlyphName;
  name: string;
  plain: string;
  tag: string;
  processing: ToolProcessing;
  availability: ToolAvailability;
  primaryRoute?: string;
  actions: ToolAction[];
};

export const lumeoTools: LumeoTool[] = BRAND_GROUPS.map((group) => ({
  key: group.key,
  name: group.name,
  plain: group.plain,
  tag: group.tag,
  processing: group.processing,
  availability: group.availability,
  ...(group.primaryRoute ? { primaryRoute: group.primaryRoute } : {}),
  actions: TOOL_REGISTRY.filter((entry) => entry.brandGroup === group.key).map(
    (entry): ToolAction => ({
      label: entry.label,
      slug: entry.slug,
      ...(entry.route ? { route: entry.route } : {}),
      live: entry.live,
      ...(entry.actionProcessing ? { processing: entry.actionProcessing } : {}),
      ...(entry.searchAliases ? { searchAliases: entry.searchAliases } : {}),
    }),
  ),
}));

export const availableTools = lumeoTools.filter((tool) => tool.availability === "available");
export const comingSoonTools = lumeoTools.filter((tool) => tool.availability === "soon");
