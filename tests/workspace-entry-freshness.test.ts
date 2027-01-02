import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read=(p:string)=>readFileSync(p,"utf8");

test("public documents use only the bounded owner-approved edge cache",()=>{
  // Error 1102 Batch 1 (owner-approved 2027-01-01): /pdf is in the
  // public allowlist with 60s fresh + 300s stale-while-revalidate,
  // build-SHA keys and admin purge; rendering and security headers
  // are unchanged, and nothing outside the allowlist is cached.
  const worker=read("worker/index.ts");
  assert.match(worker,/handlePublicEdgeCache\(request, render/);
  assert.match(worker,/isAdminMutationRequest\(originalRequest, response\)/);
  assert.match(worker,/handler\.fetch\(\.\.\.args\)/);
  // Security headers still wrap the cached response, now through the
  // bounded Cache-Control guard (2027-01-02 bypass-leak fix).
  assert.match(worker,/withProductionSecurityHeaders\(\s*request,\s*withBoundedPublicHtmlCacheControl\(request, cachedResponse\),?\s*\)/);
  assert.match(worker,/withBoundedPublicHtmlCacheControl\(\s*request,\s*await render\(\),?\s*\)/);
  const cache=read("worker/public-html-cache.ts");
  assert.match(cache,/PUBLIC_CACHE_FRESH_SECONDS = 60/);
  assert.match(cache,/PUBLIC_CACHE_STALE_SECONDS = 300/);
  assert.match(cache,/"\/pdf",/);
  const allowlist=cache.slice(cache.indexOf("PUBLIC_HTML_PATHS"),cache.indexOf("const HTML_PATH_SET"));
  assert.doesNotMatch(allowlist,/admin|build-info|maintenance/);
});

test("Workspace upload uses lightweight but identical shared upload primitives",()=>{
  const start=read("components/pdf/workspace/WorkspaceStart.tsx");
  const ui=read("components/pdf/workspace/WorkspaceEntryPrimitives.tsx");
  const shared=read("components/pdf/workspace/ToolWorkspace.tsx");
  assert.match(start,/from "@\/components\/pdf\/workspace\/WorkspaceEntryPrimitives"/);
  assert.doesNotMatch(start,/from "@\/components\/pdf\/workspace\/ToolWorkspace"/);
  assert.match(ui,/data-upload-client-ready/);
  assert.match(ui,/onFilesSelected\?\.\(selectedFiles\)/);
  assert.match(ui,/handleDragEnter/);
  assert.match(ui,/handleDrop/);
  assert.match(ui,/export function L2UploadStage/);
  assert.match(ui,/export function ToolPrivacyNote/);
  assert.match(shared,/export \{ L2UploadStage \} from "\.\/WorkspaceEntryPrimitives"/);
  assert.match(shared,/export \{ ToolPrivacyNote \} from "\.\/WorkspaceEntryPrimitives"/);
});
