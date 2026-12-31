import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveEffectivePublicToolState } from "../lib/tools/public-state.ts";
import {
  pdfToolDefinitions,
  registryPublicTools,
} from "../lib/tools/registry.ts";
import type { PublicToolStatus } from "../lib/public-catalog/types.ts";

const expectedByStatus: Record<PublicToolStatus, { discoverable: boolean; usable: boolean }> = {
  active: { discoverable: true, usable: true },
  beta: { discoverable: true, usable: true },
  coming_soon: { discoverable: true, usable: false },
  maintenance: { discoverable: true, usable: false },
  hidden: { discoverable: false, usable: false },
};

test("effective public tool state covers every enabled status without contradictions", () => {
  for (const [status, expected] of Object.entries(expectedByStatus) as Array<
    [PublicToolStatus, { discoverable: boolean; usable: boolean }]
  >) {
    assert.deepEqual(
      resolveEffectivePublicToolState({ status, isEnabled: true, maintenanceMessage: " Planned work " }),
      {
        status,
        discoverable: expected.discoverable,
        usable: expected.usable,
        message: "Planned work",
      },
    );
  }
});

test("disabled and missing catalog records fail closed as hidden", () => {
  for (const status of Object.keys(expectedByStatus) as PublicToolStatus[]) {
    const state = resolveEffectivePublicToolState({ status, isEnabled: false });
    assert.equal(state.status, "hidden");
    assert.equal(state.discoverable, false);
    assert.equal(state.usable, false);
  }

  assert.deepEqual(resolveEffectivePublicToolState(null), {
    status: "hidden",
    discoverable: false,
    usable: false,
    message: null,
  });
});

test("discovery and direct routes share the effective-state policy", () => {
  const resolver = readFileSync("lib/tools/resolve.ts", "utf8");
  const routeGate = readFileSync("lib/tools/tool-status.ts", "utf8");
  assert.match(resolver, /resolveEffectivePublicToolState\(dbTool\)/);
  assert.match(routeGate, /resolveEffectivePublicToolState\(dbTool\)/);
  assert.doesNotMatch(routeGate, /if \(!dbTool\) return \{ blocked: false \}/);
});

test("every functional public tool route renders behind the server state gate", () => {
  const routes: Record<string, string> = {
    "app/heic-to-jpeg/page.tsx": "heic-to-jpeg",
    "app/pdf/compress/page.tsx": "compress",
    "app/pdf/crop/page.tsx": "crop",
    "app/pdf/edit/page.tsx": "edit",
    "app/pdf/extract-text/page.tsx": "extract-text",
    "app/pdf/header-footer/page.tsx": "header-footer",
    "app/pdf/html-to-pdf/page.tsx": "html-to-pdf",
    "app/pdf/jpg-to-pdf/page.tsx": "jpg-to-pdf",
    "app/pdf/merge/page.tsx": "merge",
    "app/pdf/organize/page.tsx": "reorder",
    "app/pdf/page-numbers/page.tsx": "page-numbers",
    "app/pdf/pdf-to-jpg/page.tsx": "pdf-to-jpg",
    "app/pdf/pdf-to-word/page.tsx": "pdf-to-word",
    "app/pdf/sign/page.tsx": "sign",
    "app/pdf/split/page.tsx": "split",
    "app/pdf/watermark/page.tsx": "watermark",
    "app/pdf/word-to-pdf/page.tsx": "word-to-pdf",
  };

  for (const [path, slug] of Object.entries(routes)) {
    const source = readFileSync(path, "utf8");
    assert.match(source, new RegExp(`getToolBlockedState\\(\"${slug}\"\\)`), path);
    assert.match(source, /\.blocked\s*\?/, path);
    assert.match(source, /ToolMaintenanceNotice/, path);
  }
});

test("catalog unavailable listing still names every functional gated route", () => {
  const fallback = readFileSync("lib/public-catalog/fallback.ts", "utf8");

  // Signature Registry Phase 1a: the fallback listing is derived from
  // lib/tools/registry.ts; assert the derived listing itself (stronger
  // than the previous source-text pins on fallback.ts/PdfToolRegistry).
  assert.match(fallback, /registryPublicTools\(\)/);
  // A2 fail-closed: the registry listing only reaches public surfaces
  // through markCatalogUnavailable(), never as enabled/active tools.
  assert.match(fallback, /markCatalogUnavailable\(getRegistryPublicTools\(\)\)/);
  assert.doesNotMatch(fallback, /getFallbackPublicCatalog|getFallbackHomepageTools/);
  const listedSlugs = new Set(registryPublicTools().map((tool) => tool.toolSlug));
  // Organize is listed under its catalog slug "reorder".
  assert.ok(listedSlugs.has("reorder"), "reorder");
  for (const slug of ["crop", "page-numbers", "header-footer", "heic-to-jpeg"]) {
    assert.ok(listedSlugs.has(slug), slug);
  }
  const definitionSlugs = new Set(
    pdfToolDefinitions().map((definition) => definition.slug),
  );
  for (const slug of [
    "merge",
    "split",
    "compress",
    "jpg-to-pdf",
    "pdf-to-jpg",
    "sign",
    "word-to-pdf",
    "pdf-to-word",
    "organize",
    "html-to-pdf",
    "extract-text",
    "edit",
    "watermark",
  ]) {
    assert.ok(definitionSlugs.has(slug), slug);
    assert.ok(listedSlugs.has(slug === "organize" ? "reorder" : slug), slug);
  }
});

test("homepage exposes truthful beta and unavailable states without actionable links", () => {
  const source = readFileSync("components/pdf/PdfToolLauncher.tsx", "utf8");
  assert.match(source, /buildDiscoveryTiles\(resolved\)/);
  assert.match(source, /tile\.availability === "active" \|\| tile\.availability === "beta"/);
  assert.match(source, /Coming soon/);
  assert.match(source, /Maintenance/);
  assert.match(source, /available \? \(/);
  assert.match(source, /<article/);
});

test("every enabled coming-soon tool can surface on the homepage even outside the curated set", () => {
  const source = readFileSync("components/pdf/PdfToolLauncher.tsx", "utf8");
  assert.match(source, /const additionalComingSoon = tiles\.filter/);
  assert.match(source, /tile\.availability === "coming_soon"/);
  assert.match(source, /!CURATED_TOOL_SLUGS\.has\(tile\.slug\)/);
  assert.match(source, /additionalComingSoon\.map/);
  assert.match(source, /id="coming-soon-tools-heading"/);
});

test("Admin Tools explains the effective public state and counts maintenance by state", () => {
  const source = readFileSync("app/admin/(protected)/tools/page.tsx", "utf8");
  assert.match(source, /What visitors see/);
  assert.match(source, /Disabled always wins/);
  assert.match(source, /Listed and usable, with a Beta label/);
  assert.match(source, /Listed but blocked, with Coming Soon shown publicly/);
  assert.match(source, /Not listed and blocked on its direct route/);
  assert.match(source, /tool\.status === "maintenance"/);
  assert.doesNotMatch(
    source,
    /tool\.status === "maintenance" \|\| Boolean\(tool\.maintenance_message\)/,
  );
});

test("Admin saves verify an updated row, audit maintenance copy, and invalidate the shared cache", () => {
  const source = readFileSync("app/admin/(protected)/tools/actions.ts", "utf8");
  assert.match(source, /\.select\("id"\)[\s\S]*\.maybeSingle\(\)/);
  assert.match(source, /error \|\| !updatedTool/);
  assert.match(source, /maintenance_message: maintenanceMessage \|\| null/);
  assert.match(source, /updateTag\("public-pdf-catalog"\)/);
});

test("Admin layout and pages share request-scoped authorization reads", () => {
  const auth = readFileSync("lib/admin/auth.ts", "utf8");
  assert.match(auth, /const getRequestAdminContext = cache\(/);
});
