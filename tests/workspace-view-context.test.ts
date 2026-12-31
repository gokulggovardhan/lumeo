import assert from "node:assert/strict";
import test from "node:test";

import {
  adjacentWorkspacePageId,
  clampWorkspaceZoom,
  createWorkspaceViewContext,
  reconcileWorkspaceViewContext,
  sanitizeWorkspaceScrollTop,
  updateWorkspaceViewContext,
  workspaceFitModeLabel,
  workspacePagePosition,
  workspaceZoomLabel,
} from "../lib/pdf/workspace/viewContext.ts";

test("view context defaults preserve first page, fit-width, zoom 1", () => {
  const ctx = createWorkspaceViewContext("p1");
  assert.equal(ctx.currentPageId, "p1");
  assert.deepEqual(ctx.selectedPageIds, ["p1"]);
  assert.equal(ctx.fitMode, "fit-width");
  assert.equal(ctx.zoom, 1);
  assert.equal(createWorkspaceViewContext().currentPageId, null);
});

test("zoom is clamped and scroll never negative", () => {
  assert.equal(clampWorkspaceZoom(99), 4);
  assert.equal(clampWorkspaceZoom(0), 0.25);
  assert.equal(clampWorkspaceZoom(Number.NaN), 1);
  const ctx = updateWorkspaceViewContext(createWorkspaceViewContext("p1"), {
    zoom: 2,
    fitMode: "custom",
    scrollTop: -50,
  });
  assert.equal(ctx.zoom, 2);
  assert.equal(ctx.scrollTop, 0);
});

test("reconcile keeps surviving context through reorder", () => {
  const ctx = updateWorkspaceViewContext(createWorkspaceViewContext("p2"), {
    selectedPageIds: ["p2", "p3"],
    zoom: 1.5,
    scrollTop: 300,
  });
  const next = reconcileWorkspaceViewContext(
    ctx,
    ["p1", "p2", "p3"],
    ["p3", "p2", "p1"],
  );
  assert.equal(next.currentPageId, "p2");
  assert.deepEqual(next.selectedPageIds, ["p2", "p3"]);
  assert.equal(next.zoom, 1.5);
  assert.equal(next.scrollTop, 300);
});

test("deleted current page falls to nearest surviving neighbour", () => {
  const ctx = createWorkspaceViewContext("p2");
  const next = reconcileWorkspaceViewContext(
    ctx,
    ["p1", "p2", "p3"],
    ["p1", "p3"],
  );
  assert.equal(next.currentPageId, "p3");
  // Selection stays consistent with the reconciled current page.
  assert.deepEqual(next.selectedPageIds, ["p3"]);
  const empty = reconcileWorkspaceViewContext(ctx, ["p2"], []);
  assert.equal(empty.currentPageId, null);
});

test("NaN and infinite scroll never stick (verifier defect)", () => {
  const ctx = createWorkspaceViewContext("p1");
  assert.equal(sanitizeWorkspaceScrollTop(Number.NaN), 0);
  assert.equal(sanitizeWorkspaceScrollTop(Number.POSITIVE_INFINITY), 0);
  assert.equal(
    updateWorkspaceViewContext(ctx, { scrollTop: Number.NaN }).scrollTop,
    0,
  );
  const scrolled = updateWorkspaceViewContext(ctx, { scrollTop: 240 });
  assert.equal(
    updateWorkspaceViewContext(scrolled, {
      scrollTop: Number.POSITIVE_INFINITY,
    }).scrollTop,
    240,
  );
  const corrupt = { ...ctx, scrollTop: Number.NaN, zoom: Number.NaN };
  const reconciled = reconcileWorkspaceViewContext(corrupt, ["p1"], ["p1"]);
  assert.equal(reconciled.scrollTop, 0);
  assert.equal(reconciled.zoom, 1);
});

test("unknown current page reconciles deterministically, no invented neighbour (verifier defect)", () => {
  const unknown = updateWorkspaceViewContext(createWorkspaceViewContext(), {
    currentPageId: "ghost",
    selectedPageIds: ["p2"],
  });
  // "ghost" is in neither list: first surviving selected page wins.
  const next = reconcileWorkspaceViewContext(
    unknown,
    ["p1", "p2", "p3"],
    ["p1", "p2", "p3"],
  );
  assert.equal(next.currentPageId, "p2");
  assert.deepEqual(next.selectedPageIds, ["p2"]);
  // No surviving selection: first next page, never an index-(-1) artefact.
  const bare = reconcileWorkspaceViewContext(
    { ...createWorkspaceViewContext(), currentPageId: "ghost" },
    ["p1", "p2"],
    ["p2"],
  );
  assert.equal(bare.currentPageId, "p2");
  assert.deepEqual(bare.selectedPageIds, ["p2"]);
});

test("selection stays consistent with current page (verifier defect)", () => {
  const ctx = createWorkspaceViewContext("p1");
  // Moving current without a selection patch keeps current selected.
  const moved = updateWorkspaceViewContext(ctx, { currentPageId: "p3" });
  assert.deepEqual(moved.selectedPageIds, ["p3", "p1"]);
  // Duplicates and empty ids are removed, order kept.
  const deduped = updateWorkspaceViewContext(ctx, {
    selectedPageIds: ["p2", "p2", "", "p1", "p2"],
  });
  assert.deepEqual(deduped.selectedPageIds, ["p2", "p1"]);
  // An explicit empty selection cannot orphan the current page.
  const emptied = updateWorkspaceViewContext(ctx, { selectedPageIds: [] });
  assert.deepEqual(emptied.selectedPageIds, ["p1"]);
  // Clearing current explicitly works instead of the old value sticking.
  const cleared = updateWorkspaceViewContext(ctx, { currentPageId: null });
  assert.equal(cleared.currentPageId, null);
  assert.deepEqual(cleared.selectedPageIds, ["p1"]);
});

test("page position, adjacency and read-only chip labels are truthful", () => {
  assert.deepEqual(workspacePagePosition(["p1", "p2"], "p2"), {
    index: 1,
    total: 2,
    currentPageId: "p2",
  });
  assert.deepEqual(workspacePagePosition(["p1", "p2"], "ghost"), {
    index: 0,
    total: 2,
    currentPageId: "p1",
  });
  assert.deepEqual(workspacePagePosition([], null), {
    index: -1,
    total: 0,
    currentPageId: null,
  });
  assert.equal(adjacentWorkspacePageId(["p1", "p2"], "p1", "next"), "p2");
  assert.equal(adjacentWorkspacePageId(["p1", "p2"], "p2", "next"), null);
  assert.equal(adjacentWorkspacePageId(["p1", "p2"], "p1", "previous"), null);
  assert.equal(workspaceZoomLabel(1), "100%");
  assert.equal(workspaceZoomLabel(99), "400%");
  assert.equal(workspaceFitModeLabel("fit-width"), "Fit width");
  assert.equal(workspaceFitModeLabel("fit-page"), "Fit page");
  assert.equal(workspaceFitModeLabel("custom"), "Custom zoom");
});
