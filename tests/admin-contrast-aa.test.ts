import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// Admin white console regression guard (Admin D, supersedes Batch A3 dark
// values): admin small text (10-12px) must meet WCAG AA 4.5:1. Parses the
// real tokens from app/globals.css (global :root plus the
// .admin-control-center scope) and computes relative-luminance contrast
// against every background admin small text actually sits on. Translucent
// tints are pre-composited over their real backdrop; the canvas case uses
// the darkest gradient stop (#f2f1ea). If a future admin surface stacks a
// darker tint under small text, add that composite here before shipping.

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

const ink = hex("#1c1f1a");
const canvas = hex("#f2f1ea"); // --surface-canvas darkest gradient stop
const white = hex("#ffffff");

const adminBackgrounds: Array<[string, Rgb]> = [
  ["surface-input white (placeholders)", white],
  ["canvas darkest stop (topbar, page)", canvas],
  ["white card on canvas", white],
  ["ink tint 2.6% / white (metric card)", composite(ink, 0.026, white)],
  ["ink tint 4% / white (sidebar footer, hover)", composite(ink, 0.04, white)],
  ["ink tint 5% / canvas (nav hover)", composite(ink, 0.05, canvas)],
  ["seal tint 10% / white (active nav)", composite(hex("#5c7f6b"), 0.1, white)],
  ["seal tint 12% / white (selected inbox row)", composite(hex("#5c7f6b"), 0.12, white)],
  ["gold tint 10% / white (sign-out hover)", composite(hex("#c9a667"), 0.1, white)],
];

for (const token of ["--text-subtle", "--text-muted", "--lumeo-paper-600", "--text-accent", "--text-success", "--text-danger"]) {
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
    assert.ok(levels[i - 1] < levels[i], `hierarchy inverted at step ${i}`);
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

// Owner screenshots 2026-12-28 regression: headings/descriptions were ink
// on the dark public canvas because the shell used Tailwind
// bg-[var(--surface-canvas)] (background-color, invalid for a gradient,
// computed transparent). The admin scope must paint its own canvas, and
// no admin surface may reintroduce a hard dark panel or light-on-light
// text left over from the dark console.
test("admin shell paints its own light canvas at the scope root", () => {
  const shell = readFileSync(
    new URL("../components/admin/ControlCenterShell.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(shell, /bg-\[var\(--surface-canvas\)\]/);
  assert.match(adminBlock, /background:\s*var\(--surface-canvas\);/);
  assert.match(adminBlock, /color:\s*var\(--text-primary\);/);
  assert.match(adminBlock, /color-scheme:\s*light;/);
});

test("no admin surface uses hard dark panels or light-on-light text", () => {
  const roots = ["../app/admin", "../components/admin"];
  for (const root of roots) {
    const dir = new URL(`${root}/`, import.meta.url);
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) {
      if (!/\.(tsx|ts)$/.test(entry)) continue;
      const source = readFileSync(new URL(entry, dir), "utf8");
      assert.doesNotMatch(
        source,
        /rgba\((?:24,27,23|8,16,29),/,
        `${root}/${entry} reintroduces a hard dark panel under ink text`,
      );
      assert.doesNotMatch(
        source,
        /text-\[#(?:FFD9D9|D7E9DE|E8D8AF|F0C0BC|DDF5E9|CBA052)\]/,
        `${root}/${entry} reintroduces light-on-light text`,
      );
    }
  }
});

test("admin primary fills keep ivory button text at AA", () => {
  const onAccent = hex(resolve("--text-on-accent", true));
  for (const token of [
    "--action-primary",
    "--action-primary-hover",
    "--emerald-500",
    "--emerald-600",
    "--lumeo-seal-500",
    "--lumeo-seal-600",
  ]) {
    const ratio = contrast(onAccent, hex(resolve(token, true)));
    assert.ok(ratio >= 4.5, `${token} under --text-on-accent: ${ratio.toFixed(2)}:1 < 4.5:1`);
  }
});

test("admin chip accent steps meet AA on their tinted backgrounds", () => {
  const champagne = contrast(
    hex(resolve("--champagne-400", true)),
    composite(hex("#c9a667"), 0.18, white),
  );
  assert.ok(champagne >= 4.5, `--champagne-400 chip: ${champagne.toFixed(2)}:1 < 4.5:1`);
  const aura = contrast(
    hex(resolve("--lumeo-aura-300", true)),
    composite(hex("#8c9a91"), 0.18, white),
  );
  assert.ok(aura >= 4.5, `--lumeo-aura-300 chip: ${aura.toFixed(2)}:1 < 4.5:1`);
});

test("sidebar nav scrollbar is hidden visually but scrolling remains", () => {
  const sidebar = readFileSync(
    new URL("../components/admin/ControlCenterSidebar.tsx", import.meta.url),
    "utf8",
  );
  assert.match(sidebar, /admin-nav-scroll[^"]*overflow-y-auto/);
  assert.match(css, /\.admin-nav-scroll\s*\{[^}]*scrollbar-width:\s*none;/);
  assert.match(css, /\.admin-nav-scroll::-webkit-scrollbar\s*\{[^}]*display:\s*none;/);
  assert.doesNotMatch(sidebar, />\s*secure\s*</);
});

test("admin touch targets stay at least 44px and chart bars show keyboard focus", () => {
  const roots = ["../app/admin", "../components/admin"];
  for (const root of roots) {
    const dir = new URL(`${root}/`, import.meta.url);
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) {
      if (!/\.(tsx|ts)$/.test(entry)) continue;
      const source = readFileSync(new URL(entry, dir), "utf8");
      assert.doesNotMatch(source, /min-h-(?:9|10)\b/, `${root}/${entry} has a sub-44px touch target`);
    }
  }
  const chart = readFileSync(
    new URL("../components/admin/analytics/AnalyticsTrendChart.tsx", import.meta.url),
    "utf8",
  );
  assert.match(chart, /focus-visible:ring-2/);
  assert.doesNotMatch(chart, /focus:outline-none/);
  const table = readFileSync(
    new URL("../components/admin/AdminDataTable.tsx", import.meta.url),
    "utf8",
  );
  assert.match(table, /tabIndex=\{0\}/);
});
