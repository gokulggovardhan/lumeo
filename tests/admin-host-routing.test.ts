import assert from "node:assert/strict";
import test from "node:test";

import { adminHostAction } from "../worker/admin-host.ts";

test("admin subdomain root opens the Admin Console directly", () => {
  assert.deepEqual(adminHostAction("https://admin.lumeo.in/"), {
    type: "rewrite",
    pathname: "/admin",
  });
});

test("admin paths, build-info and static assets pass through", () => {
  for (const url of [
    "https://admin.lumeo.in/admin",
    "https://admin.lumeo.in/admin/login",
    "https://admin.lumeo.in/admin/analytics/live",
    "https://admin.lumeo.in/api/build-info",
    "https://admin.lumeo.in/_next/static/chunk.js",
    "https://admin.lumeo.in/brand/lumeo-pdf-mark-96.webp",
    "https://admin.lumeo.in/favicon.ico",
  ]) {
    assert.equal(adminHostAction(url), null, url);
  }
});

test("public pages on the admin host redirect to the canonical apex", () => {
  assert.deepEqual(adminHostAction("https://admin.lumeo.in/pdf/merge?x=1"), {
    type: "redirect",
    url: "https://lumeo.in/pdf/merge?x=1",
  });
  assert.deepEqual(adminHostAction("https://admin.lumeo.in/api/feedback"), {
    type: "redirect",
    url: "https://lumeo.in/api/feedback",
  });
});

test("apex and local hosts are untouched (apex /admin preserved)", () => {
  for (const url of [
    "https://lumeo.in/admin",
    "https://lumeo.in/admin/login",
    "https://www.lumeo.in/admin",
    "http://127.0.0.1:3001/admin",
  ]) {
    assert.equal(adminHostAction(url), null, url);
  }
});
