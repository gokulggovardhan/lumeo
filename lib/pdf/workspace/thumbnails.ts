// Shared workspace thumbnail model (Premium Refinement V1.0, Batch A).
// The virtualization window math stays single-sourced in the Edit rail's
// original module and is re-exported here so the workspace rail and the
// Edit sidebar share one implementation, never a fork. This module is
// pure: no document bytes, no storage, no network.
import type { WorkspacePage } from "./model.ts";

export {
  THUMBNAIL_OVERSCAN_ROWS,
  THUMBNAIL_ROW_HEIGHT_PX,
  THUMBNAIL_VIRTUALIZE_AFTER,
  computeThumbnailWindow,
  scrollTopForThumbnail,
  type ThumbnailWindow,
} from "../edit/thumbnailVirtualization.ts";

export type WorkspaceRailPage = {
  /** Stable workspace page identity; never the array index. */
  id: string;
  /** Position among visible pages, for the page-number label only. */
  index: number;
  rotation: WorkspacePage["rotation"];
};

/**
 * Rail page model: visible pages only, keyed by stable page id.
 * Deleted pages are absent and provenance is never exposed to the rail.
 */
export function workspaceRailPages(
  pages: readonly WorkspacePage[],
): readonly WorkspaceRailPage[] {
  const rail: WorkspaceRailPage[] = [];
  for (const page of pages) {
    if (page.deleted) continue;
    rail.push({ id: page.id, index: rail.length, rotation: page.rotation });
  }
  return rail;
}
