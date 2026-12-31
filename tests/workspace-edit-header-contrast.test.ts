import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Regression guard for the mobile WebKit connected Workspace Edit axe
// failure (color-contrast serious x2, PR #807 head 44823002, run
// 52902101714): the "PDF Workspace" BrandLockup eyebrow and the
// "PDF Tools" header button, both white text, measured 4.23:1
// (#d8dad8 on #606560). Settled, white on the solid glass tint
// rgb(46 52 45) is ~12.8:1, so the failure was the header caught
// mid `lumeo-nav-enter` opacity fade over the light PDF page behind
// the sticky header. The connected-Edit audit is the one surface
// without a settle delay, so it can sample any animation frame;
// darkening a colour token cannot fix that (even a black tint fails
// AA below ~65% opacity over white). The entrance therefore keeps
// its translate motion but must never fade the text-bearing header.

type Rgb = [number, number, number];

function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToken(source: string, name: string): Rgb {
  const match = source.match(
    new RegExp(`${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)\\s*;`),
  );
  assert.ok(match, `${name} token not found`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

test("Workspace header entrance never fades text below AA contrast", () => {
  const globals = readFileSync("app/globals.css", "utf8");
  const keyframes = globals.match(
    /@keyframes lumeo-nav-enter \{([\s\S]*?)\n\}/,
  );
  assert.ok(keyframes, "lumeo-nav-enter keyframes not found");
  assert.doesNotMatch(
    keyframes[1],
    /opacity\s*:/,
    "lumeo-nav-enter must not animate opacity: white header text " +
      "over the light PDF page fails WCAG AA mid-fade",
  );
  assert.match(keyframes[1], /translateY\(-7px\)/);
  assert.match(keyframes[1], /translateY\(0\)/);
});

test("Workspace header white text clears AA on the settled glass tokens", () => {
  const globals = readFileSync("app/globals.css", "utf8");
  const tokens = readFileSync("app/aura-v2-tokens.css", "utf8");
  const glass = rgbToken(tokens, "--v2-glass-tint-rgb");
  const paper = rgbToken(globals, "--paper-rgb");
  const white: Rgb = [255, 255, 255];

  // BrandLockup "PDF Workspace" eyebrow: text-white on glass-regular.
  assert.ok(
    contrast(white, glass) >= 4.5,
    `eyebrow contrast ${contrast(white, glass).toFixed(2)} < 4.5`,
  );

  // "PDF Tools" button: text-white on rgba(var(--paper-rgb), 0.075)
  // composited over the same glass tint.
  const buttonBg = paper.map(
    (value, index) => 0.075 * value + 0.925 * glass[index],
  ) as Rgb;
  assert.ok(
    contrast(white, buttonBg) >= 4.5,
    `PDF Tools contrast ${contrast(white, buttonBg).toFixed(2)} < 4.5`,
  );

  const brand = readFileSync("components/BrandMark.tsx", "utf8");
  assert.match(brand, /"text-white"/);
  assert.match(brand, /PDF Workspace/);
  const menu = readFileSync(
    "components/public/PublicPdfToolsMenuClient.tsx",
    "utf8",
  );
  assert.match(menu, /bg-\[rgba\(var\(--paper-rgb\),0\.075\)\][^"]*text-white/);
  assert.match(menu, /<span>PDF Tools<\/span>/);
});
