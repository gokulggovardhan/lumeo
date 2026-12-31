import assert from "node:assert/strict";
import test from "node:test";

import {
  clampWorkspaceZoom,
  createWorkspaceViewContext,
  reconcileWorkspaceViewContext,
  updateWorkspaceViewContext,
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
  assert.deepEqual(next.selectedPageIds, []);
  const empty = reconcileWorkspaceViewContext(ctx, ["p2"], []);
  assert.equal(empty.currentPageId, null);
});
