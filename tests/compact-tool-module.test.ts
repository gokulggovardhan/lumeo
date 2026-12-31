import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Compact essential module pilot guard (2026-12-31). The component is
// .tsx, which the node --test strip-types runner cannot import, so this
// guard parses the co-located data from source. Budgets: paragraph
// <=45 words, facts <=3, FAQs <=2 (answer <=35 words), total visible
// words excluding related-tool names <=120 (help label counted),
// related links 3-4 internal, never to Merge/Split.

const PILOT = [
  { route: "/pdf/pdf-to-word", page: "app/pdf/pdf-to-word/page.tsx", total: 67 },
  { route: "/pdf/crop", page: "app/pdf/crop/page.tsx", total: 43 },
  { route: "/heic-to-jpeg", page: "app/heic-to-jpeg/page.tsx", total: 39 },
] as const;

const component = readFileSync(
  "components/pdf/CompactToolModule.tsx",
  "utf8",
);

function words(text: string): number {
  return text.split(/\s+/).filter((token) => /[A-Za-z0-9]/.test(token)).length;
}

function quoted(block: string, field: string): string {
  const match = block.match(new RegExp(`${field}:\\s*"([^"]+)"`));
  assert.ok(match, `missing ${field}`);
  return match[1];
}

function routeBlock(route: string): string {
  const start = component.indexOf(`"${route}": {`);
  assert.notEqual(start, -1, `missing pilot route ${route}`);
  const rest = component.slice(start);
  const end = rest.indexOf("\n  },");
  assert.notEqual(end, -1, `unterminated pilot route ${route}`);
  return rest.slice(0, end);
}

test("pilot route set is exactly the 3 non-protected tools", () => {
  const routes: string[] = [...component.matchAll(/^ {2}"(\/[^"]+)": \{/gm)].map(
    (match) => match[1],
  );
  assert.ok(!routes.includes("/pdf/merge"));
  assert.ok(!routes.includes("/pdf/split"));
  assert.deepEqual(routes, PILOT.map((entry) => entry.route));
});

test("each pilot module stays inside the compact word budget", () => {
  for (const { route, total } of PILOT) {
    const block = routeBlock(route);
    const heading = quoted(block, "heading");
    const paragraph = quoted(block, "paragraph");
    const factsBlock = block.match(/facts: \[([\s\S]*?)\]/)?.[1] ?? "";
    const facts = [...factsBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const faqQuestion = block.match(/question:\s*"([^"]+)"/)?.[1];
    const faqAnswer = block.match(/answer:\s*"([^"]+)"/)?.[1];

    assert.ok(words(paragraph) <= 45, `${route} paragraph over 45 words`);
    assert.ok(facts.length >= 1 && facts.length <= 3, `${route} facts`);
    assert.ok(!faqQuestion === !faqAnswer, `${route} faq pair`);
    if (faqAnswer) {
      assert.ok(words(faqAnswer) <= 35, `${route} faq answer over 35 words`);
    }

    const visible =
      words(heading) +
      words(paragraph) +
      facts.reduce((sum, fact) => sum + words(fact), 0) +
      (faqQuestion ? words(faqQuestion) + words(faqAnswer ?? "") : 0) +
      words("PDF guides");
    assert.ok(visible <= 120, `${route} total ${visible} over 120 words`);
    assert.equal(visible, total, `${route} visible word count drifted`);
  }
});

test("related links are 3-4 internal links, never Merge or Split", () => {
  for (const { route } of PILOT) {
    const block = routeBlock(route);
    const hrefs = [...block.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length >= 3 && hrefs.length <= 4, `${route} related`);
    for (const href of hrefs) {
      assert.ok(href.startsWith("/"), `${route} related must be internal`);
      assert.notEqual(href, "/pdf/merge");
      assert.notEqual(href, "/pdf/split");
      assert.notEqual(href, route);
    }
  }
  assert.match(component, /href="\/guides"/);
  assert.match(component, /PDF guides/);
});

test("pilot pages render the compact module, not the SEO block", () => {
  for (const { route, page } of PILOT) {
    const source = readFileSync(page, "utf8");
    assert.ok(source.includes(`<CompactToolModule route="${route}" />`));
    assert.doesNotMatch(source, /ToolSeoContent/);
  }
});

test("Merge and Split are totally excluded from the pilot", () => {
  for (const [page, route] of [
    ["app/pdf/merge/page.tsx", "/pdf/merge"],
    ["app/pdf/split/page.tsx", "/pdf/split"],
  ] as const) {
    const source = readFileSync(page, "utf8");
    assert.ok(source.includes(`<ToolSeoContent route="${route}" />`));
    assert.doesNotMatch(source, /CompactToolModule/);
  }
});

test("module has no hidden text and keeps 44px accessible targets", () => {
  assert.doesNotMatch(component, /sr-only|display:\s*none|aria-hidden/);
  assert.doesNotMatch(component, /className="[^"]*(?:^|\s)hidden(?:\s|")/);
  assert.match(component, /aria-labelledby=\{headingId\}/);
  assert.match(component, /data-testid="compact-tool-module"/);
  assert.ok(
    (component.match(/min-h-\[44px\]/g) ?? []).length >= 2,
    "FAQ summary and links need 44px targets",
  );
  assert.match(component, /lumeo-focus-ring/);
});

test("pilot schema featureList claims are visible-module truth only", () => {
  const allowed: Record<string, readonly string[]> = {
    "/pdf/pdf-to-word": [
      "Editable text reconstruction",
      "Browser-only local processing",
    ],
    "/pdf/crop": [
      "Drag to select crop area",
      "Aspect ratio presets",
      "Crop all, current, or selected pages",
      "No file upload",
    ],
    "/heic-to-jpeg": [
      "Batch HEIC and HEIF conversion",
      "High-quality JPEG output",
      "No photo upload",
    ],
  };
  for (const { route, page } of PILOT) {
    const source = readFileSync(page, "utf8");
    const list = source.match(/featureList: \[([\s\S]*?)\]/)?.[1] ?? "";
    const entries = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(entries.length > 0, `${route} featureList missing`);
    for (const entry of entries) {
      assert.ok(
        allowed[route].includes(entry),
        `${route} schema claim not in visible allowlist: ${entry}`,
      );
    }
    assert.doesNotMatch(source, /Preserves page geometry/);
    assert.doesNotMatch(source, /"Companion-file inspection"/);
    assert.doesNotMatch(source, /FaqSchema|HowToSchema|FAQPage|"HowTo"/);
  }
});

test("e2e height guard keeps the pilot height budgets", () => {
  const spec = readFileSync("e2e/compact-tool-module.spec.ts", "utf8");
  assert.match(spec, /295/);
  assert.match(spec, /320/);
  assert.match(spec, /390/);
  assert.match(spec, /1280/);
});
