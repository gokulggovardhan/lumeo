import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PUBLIC_ROUTE_PATHS } from "../lib/public-site/routes.ts";

// Admin data-truth guard (owner screenshots 2026-12-28): seven tools showed
// category "None" and SEO showed "0/27 configured" even though code defaults
// serve all 27 routes. Both fixes are data/wording truth only: no public
// title, description, route, Merge or Split change, and no SEO DB seed.

const migration = readFileSync(
  "supabase/migrations/20261228050000_tool_categories_edit_image.sql",
  "utf8",
);
const fallback = readFileSync("lib/public-catalog/fallback.ts", "utf8");
const seoPage = readFileSync("app/admin/(protected)/seo/page.tsx", "utf8");

const editTools = ["sign", "edit", "watermark", "crop", "page-numbers", "header-footer"];

test("category migration creates Edit & Sign (50) and Image Tools (60) idempotently", () => {
  assert.match(migration, /\('edit-pdf', 'Edit & Sign', '[^']+', 50\)/);
  assert.match(migration, /\('image-tools', 'Image Tools', '[^']+', 60\)/);
  assert.match(migration, /on conflict \(slug\) do update/);
  assert.doesNotMatch(migration, /insert into public\.seo_settings/i);
  assert.doesNotMatch(migration, /drop table|delete from public\.pdf_tools/i);
});

test("category migration backfills only null rows and fails loudly if incomplete", () => {
  for (const slug of editTools) assert.ok(migration.includes(`'${slug}'`), slug);
  assert.match(migration, /slug = 'edit-pdf'\)[\s\S]*?and category_id is null;/);
  assert.match(migration, /where slug = 'heic-to-jpeg'\s+and category_id is null;/);
  assert.equal((migration.match(/and category_id is null;/g) ?? []).length, 2);
  assert.match(migration, /raise exception 'Tool category backfill incomplete'/);
  assert.match(migration, /count\(distinct slug\)[\s\S]*?<> 7/);
});

test("fallback catalog agrees with the migration, HEIC is Image Tools not Convert to PDF", () => {
  assert.match(fallback, /"image-tools": \{[\s\S]*?name: "Image Tools",[\s\S]*?sortOrder: 60,/);
  assert.match(fallback, /"edit-pdf": \{[\s\S]*?name: "Edit & Sign",[\s\S]*?sortOrder: 50,/);
  assert.match(fallback, /"heic-to-jpeg": "image-tools",/);
  assert.doesNotMatch(fallback, /"heic-to-jpeg": "convert-to-pdf"/);
  for (const slug of editTools) {
    assert.match(fallback, new RegExp(`"?${slug}"?: "edit-pdf",`), slug);
  }
});

test("admin SEO states override truth instead of implying missing SEO", () => {
  assert.equal(PUBLIC_ROUTE_PATHS.length, 27);
  assert.match(seoPage, /on code defaults/);
  assert.match(seoPage, /No database overrides\. Every route serves its complete code-default/);
  assert.match(seoPage, /"— override" : "— code default"/);
  assert.match(seoPage, /title="No overrides"/);
  assert.doesNotMatch(seoPage, /configured|— missing|No SEO records|Full coverage|Route coverage/);
});
