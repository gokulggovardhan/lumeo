import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// Batch A3 regression guard: admin small text (10-12px) must meet WCAG AA
// 4.5:1. Parses the real tokens from app/globals.css (global :root plus the
// .admin-control-center scope) and computes relative-luminance contrast
// against every background admin --text-subtle actually sits on, plus the
// defensive raised/elevated/floating surfaces. Backgrounds that are
// translucent overlays are pre-composited over their real backdrop; the
// canvas cases use the lightest gradient stop (#222421) with the brass
// radial at peak (top-right, where the dashboard revision box and metric
// cards sit). If a future admin surface stacks a light overlay on
// --surface-elevated, add that composite here before shipping it.

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function tokenValue(scope: string, name: string): string | null {
  const match = scope.match(new RegExp(`${name}:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
const adminBlockMatch = css.match(/\.admin-control-center\s*\{([^}]*)\}/);
const adminBlock = adminBlockMatch ? adminBlockMatch[1] : "";

function resolve(name: string, scoped: boolean): string {
  let value: string | null = (scoped ? tokenValue(adminBlock, name) : null) ?? tokenValue(rootBlock, name);
  assert.ok(value, `${name} must be defined`);
  for (let depth = 0; depth < 8; depth += 1) {
    const ref: RegExpMatchArray | null = value.match(/^var\((--[\w-]+)\)$/);
    if (!ref) return value;
    value = (scoped ? tokenValue(adminBlock, ref[1]) : null) ?? tokenValue(rootBlock, ref[1]);
    assert.ok(value, `${ref[1]} must be defined`);
  }
  throw new Error(`token chain too deep for ${name}`);
}

type Rgb = [number, number, number];
function hex(value: string): Rgb {
  const match = value.match(/^#([0-9a-f]{6})$/i);
  assert.ok(match, `expected hex colour, got ${value}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}
function composite(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha))) as Rgb;
}

const paper = hex("#f2efe6");
const canvasLightest = hex("#222421"); // --surface-canvas lightest gradient stop
const canvasBrassPeak = composite(hex("#c9a667"), 0.06, canvasLightest);
const sectionCard = composite([24, 27, 23], 0.72, canvasBrassPeak); // AdminSectionCard
const sidebar = composite([17, 19, 16], 0.78, canvasBrassPeak);
const mobilePanel = composite([23, 25, 22], 0.98, canvasBrassPeak);

const adminBackgrounds: Array<[string, Rgb]> = [
  ["surface-input #212420 (placeholders)", hex("#212420")],
  ["canvas lightest + brass radial peak (topbar, dashboard note)", canvasBrassPeak],
  ["revision box paper 2.5% / canvas peak", composite(paper, 0.025, canvasBrassPeak)],
  ["metric card paper 2.6% / canvas peak", composite(paper, 0.026, canvasBrassPeak)],
  ["section card / canvas peak (tools, dashboard, live traffic)", sectionCard],
  ["table header paper 2.8% / section card", composite(paper, 0.028, sectionCard)],
  ["table row hover paper 2.2% / section card", composite(paper, 0.022, sectionCard)],
  ["sidebar / canvas peak", sidebar],
  ["sidebar footer paper 3.5% / sidebar", composite(paper, 0.035, sidebar)],
  ["sidebar nav hover paper 4% / sidebar (icon)", composite(paper, 0.04, sidebar)],
  ["mobile panel rgba(23,25,22,0.98)", mobilePanel],
  ["mobile account box paper 3.5% / panel", composite(paper, 0.035, mobilePanel)],
  ["surface-raised #292c27 (defensive)", hex("#292c27")],
  ["surface-elevated #2f322c (defensive)", hex("#2f322c")],
  ["surface-floating #2e342d (defensive)", hex("#2e342d")],
];

for (const token of ["--text-subtle", "--text-muted", "--lumeo-paper-600"]) {
  test(`admin ${token} meets WCAG AA 4.5:1 on every admin background`, () => {
    const fg = hex(resolve(token, true));
    for (const [name, bg] of adminBackgrounds) {
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= 4.5, `${token} on ${name}: ${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  });
}

test("admin text hierarchy stays ordered primary > secondary > muted > subtle", () => {
  const levels = ["--text-primary", "--text-secondary", "--text-muted", "--text-subtle"].map(
    (token) => luminance(hex(resolve(token, true))),
  );
  for (let i = 1; i < levels.length; i += 1) {
    assert.ok(levels[i - 1] > levels[i], `hierarchy inverted at step ${i}`);
  }
});

test("global tokens unchanged so public and Merge/Split rendering do not move", () => {
  assert.equal(resolve("--text-subtle", false), "#69665f");
  assert.equal(resolve("--text-muted", false), "#9c9a8e");
  assert.equal(resolve("--lumeo-paper-600", false), "#837966");
});

test("no admin usage dilutes --text-subtle with an opacity modifier", () => {
  const roots = ["../app/admin", "../components/admin"];
  for (const root of roots) {
    const dir = new URL(`${root}/`, import.meta.url);
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) {
      if (!/\.(tsx|ts)$/.test(entry)) continue;
      const source = readFileSync(new URL(entry, dir), "utf8");
      assert.doesNotMatch(
        source,
        /text-\[var\(--text-subtle\)\]\//,
        `${root}/${entry} dilutes --text-subtle below AA`,
      );
    }
  }
});
