import "server-only";

import {
  buildRegistryDiscoveryTiles,
  buildRegistryTiles,
  type Tile,
  type TileAccent,
  type ToolDiscoveryAvailability,
} from "@/lib/tools/registry";
import type { ResolvedTool } from "@/lib/tools/resolve";

export type { Tile, TileAccent, ToolDiscoveryAvailability };

// Discovery tiles are derived from the Signature Registry
// (lib/tools/registry.ts, Phase 1a) -- labels, descriptions, categories,
// accents and popularity live there exactly once. Tile shape and values
// are unchanged; see tests/tool-registry-equivalence.test.ts.
export function buildTiles(tools: ResolvedTool[]): Tile[] {
  return buildRegistryTiles(tools);
}

export function buildDiscoveryTiles(tools: ResolvedTool[]): Tile[] {
  return buildRegistryDiscoveryTiles(tools);
}
