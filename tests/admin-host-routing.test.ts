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

test("apex and www /admin redirect to the proven admin subdomain", () => {
  assert.deepEqual(adminHostAction("https://lumeo.in/admin"), {
    type: "redirect",
    url: "https://admin.lumeo.in/admin",
  });
  assert.deepEqual(
    adminHostAction("https://www.lumeo.in/admin/login?next=%2Fadmin"),
    { type: "redirect", url: "https://admin.lumeo.in/admin/login?next=%2Fadmin" },
  );
});

test("apex public pages and local hosts are untouched", () => {
  for (const url of [
    "https://lumeo.in/",
    "https://lumeo.in/pdf/merge",
    "https://lumeo.in/administrator",
    "http://127.0.0.1:3001/admin",
  ]) {
    assert.equal(adminHostAction(url), null, url);
  }
});
