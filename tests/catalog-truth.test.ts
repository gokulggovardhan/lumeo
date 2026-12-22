import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

import { PUBLIC_ROUTE_PATHS } from "../lib/public-site/routes.ts";
import { lumeoTools } from "../lib/tools/catalog.ts";
import robots from "../app/robots.ts";

// Catalog truth guard: the static catalog is the public claim about what
// Lumeo does and where documents are processed. It must never claim a
// server path (processing is on-browser only), never claim an action live
// without a real route/page, and never expose gated actions early.
const GATED_PENDING = [
  "redact",
  "remove-metadata",
  "searchable-pdf",
  "read-scan-text",
  "multi-language",
  "deskew",
  "flatten",
];

test("every tool and action processes on-browser only", () => {
  for (const tool of lumeoTools) {
    assert.equal(tool.processing, "browser", `${tool.key} processing`);
    for (const action of tool.actions) {
      if (action.processing !== undefined) {
        assert.equal(action.processing, "browser", `${action.slug} processing`);
      }
    }
  }
});

test("live actions have a real route and page; pending actions have no route", () => {
  const slugs = new Set<string>();
  let live = 0;
  let pending = 0;
  for (const tool of lumeoTools) {
    for (const action of tool.actions) {
      assert.ok(!slugs.has(action.slug), `duplicate slug ${action.slug}`);
      slugs.add(action.slug);
      if (action.live) {
        live += 1;
        assert.ok(action.route, `${action.slug} live without route`);
        const page = `app${action.route}/page.tsx`;
        assert.ok(existsSync(page), `${action.slug} route page missing: ${page}`);
      } else {
        pending += 1;
        assert.equal(action.route, undefined, `${action.slug} pending with route`);
      }
    }
  }
  // Flatten demoted 2026-12-22: Compress has no flatten mode, so claiming
  // it live was untrue. 48 actions = 29 live / 19 pending.
  assert.equal(live + pending, 48);
  assert.equal(live, 29);
  assert.equal(pending, 19);
});

test("gated actions stay pending until qualified", () => {
  const bySlug = new Map(
    lumeoTools.flatMap((tool) => tool.actions.map((a) => [a.slug, a])),
  );
  for (const slug of GATED_PENDING) {
    const action = bySlug.get(slug);
    assert.ok(action, `missing gated action ${slug}`);
    assert.equal(action.live, false, `${slug} must stay pending`);
    assert.equal(action.route, undefined, `${slug} must stay unrouted`);
  }
});

test("sitemap routes are unique and cover every live catalog route", () => {
  assert.equal(new Set(PUBLIC_ROUTE_PATHS).size, PUBLIC_ROUTE_PATHS.length);
  const publicPaths = new Set(PUBLIC_ROUTE_PATHS);
  for (const tool of lumeoTools) {
    for (const action of tool.actions) {
      if (action.live && action.route) {
        assert.ok(
          publicPaths.has(action.route),
          `live route ${action.route} missing from sitemap registry`,
        );
      }
    }
  }
  for (const path of PUBLIC_ROUTE_PATHS) {
    assert.ok(!path.startsWith("/admin"), `admin path in sitemap: ${path}`);
    assert.ok(!path.startsWith("/api"), `api path in sitemap: ${path}`);
  }
});

test("robots disallows crawl-waste only, never noindex HTML", () => {
  const rules = robots().rules;
  const rule = Array.isArray(rules) ? rules[0] : rules;
  const disallow = ([] as string[]).concat(rule?.disallow ?? []);
  for (const path of ["/api/", "/office-runtime/", "/ocr/"]) {
    assert.ok(disallow.includes(path), `robots must disallow ${path}`);
  }
  for (const path of disallow) {
    assert.ok(
      !["/admin", "/internal", "/pdf/add", "/pdf/finish", "/pdf-tools/"].some(
        (prefix) => path.startsWith(prefix),
      ),
      `robots must not disallow noindex HTML: ${path}`,
    );
  }
});
