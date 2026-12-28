import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canMoveElementZOrder,
  canResizeElement,
  createImageElement,
  createInkElement,
  createShapeElement,
  createTextElement,
  createWhiteoutElement,
  deleteElement,
  duplicateElement,
  elementsForPage,
  fitPlacedImagePlacement,
  isLineShape,
  moveElementByArrowKey,
  moveElementZOrder,
  patchElement,
  resizeElementByArrowKey,
  sniffPlacedImageMimeType,
  validatePlacedImageDataUrl,
  validatePlacedImageDimensions,
  validatePlacedImageFile,
} from "../lib/pdf/edit/elements.ts";

test("createTextElement produces sensible defaults", () => {
  const el = createTextElement("el-1", 0, 40, 45);
  assert.equal(el.type, "text");
  assert.equal(el.id, "el-1");
  assert.equal(el.pageIndex, 0);
  assert.equal(el.xPct, 40);
  assert.equal(el.yPct, 45);
  assert.ok(el.widthPct > 0);
  assert.ok(el.heightPct > 0);
  if (el.type === "text") {
    assert.equal(el.text, "");
    assert.equal(el.bold, false);
    assert.equal(el.italic, false);
    assert.equal(el.underline, false);
  }
});

test("underline survives a patchElement call", () => {
  const el = createTextElement("el-underline", 0, 10, 10);
  const patched = patchElement([el], "el-underline", { underline: true });
  const found = patched.find((item) => item.id === "el-underline");
  assert.ok(found?.type === "text" && found.underline === true);
});

test("createShapeElement carries the requested shapeKind", () => {
  const rect = createShapeElement("el-2", 0, 10, 10, "rect");
  const highlight = createShapeElement("el-3", 0, 10, 10, "highlight");
  if (rect.type === "shape") assert.equal(rect.shapeKind, "rect");
  if (highlight.type === "shape") {
    assert.equal(highlight.shapeKind, "highlight");
    assert.ok(highlight.opacity < 1, "highlight preset should default to partial opacity");
  }
});

test("createWhiteoutElement defaults to white", () => {
  const el = createWhiteoutElement("el-4", 0, 10, 10);
  assert.equal(el.type, "whiteout");
  if (el.type === "whiteout") assert.equal(el.color, "white");
});

test("createInkElement stores the given bounding box and PNG data URL", () => {
  const el = createInkElement("el-5", 0, 5, 5, 30, 10, "data:image/png;base64,abc");
  assert.equal(el.type, "ink");
  assert.equal(el.widthPct, 30);
  assert.equal(el.heightPct, 10);
  if (el.type === "ink") assert.equal(el.pngDataUrl, "data:image/png;base64,abc");
});

test("canResizeElement is false only for ink (placed images resize like shapes)", () => {
  assert.equal(canResizeElement(createTextElement("a", 0, 0, 0)), true);
  assert.equal(canResizeElement(createShapeElement("b", 0, 0, 0, "rect")), true);
  assert.equal(canResizeElement(createWhiteoutElement("c", 0, 0, 0)), true);
  assert.equal(canResizeElement(createInkElement("d", 0, 0, 0, 10, 10, "data:x")), false);
  const image = createImageElement("e", 0, { xPct: 10, yPct: 10, widthPct: 20, heightPct: 20 }, {
    dataUrl: "data:image/png;base64,abc",
    mimeType: "image/png",
    naturalWidth: 100,
    naturalHeight: 100,
  });
  assert.ok(image && canResizeElement(image));
});

test("isLineShape is true only for shape elements with shapeKind line", () => {
  assert.equal(isLineShape(createShapeElement("a", 0, 0, 0, "line")), true);
  assert.equal(isLineShape(createShapeElement("b", 0, 0, 0, "rect")), false);
  assert.equal(isLineShape(createTextElement("c", 0, 0, 0)), false);
});

test("patchElement updates only the matching id, leaving others untouched", () => {
  const elements = [createTextElement("a", 0, 10, 10), createTextElement("b", 0, 20, 20)];
  const patched = patchElement(elements, "a", { xPct: 99 });
  assert.equal(patched[0].xPct, 99);
  assert.equal(patched[1].xPct, 20);
  assert.notEqual(patched, elements, "should return a new array");
});

test("deleteElement removes only the matching id", () => {
  const elements = [createTextElement("a", 0, 0, 0), createTextElement("b", 0, 0, 0)];
  const next = deleteElement(elements, "a");
  assert.equal(next.length, 1);
  assert.equal(next[0].id, "b");
});

test("elementsForPage filters by pageIndex", () => {
  const elements = [createTextElement("a", 0, 0, 0), createTextElement("b", 1, 0, 0), createTextElement("c", 0, 0, 0)];
  const page0 = elementsForPage(elements, 0);
  assert.equal(page0.length, 2);
  assert.deepEqual(page0.map((e) => e.id), ["a", "c"]);
});

// Phase 9.3 regression coverage: EditElementView.tsx's overlay elements
// (text/shape/whiteout/ink) previously had no keyboard-only way to move or
// resize -- only Delete/Backspace worked, unlike TextRunOverlay's full
// keyboard nav. moveElementByArrowKey/resizeElementByArrowKey are the pure
// clamping logic behind the new Arrow/Shift+Arrow handling; covered here
// since this project has no component-level test harness to exercise the
// key events themselves.
test("moveElementByArrowKey translates by the given delta", () => {
  const el = createTextElement("a", 0, 40, 45);
  const moved = moveElementByArrowKey(el, 5, -3);
  assert.equal(moved.xPct, 45);
  assert.equal(moved.yPct, 42);
});

test("moveElementByArrowKey clamps to the stage edges, never past 0 or 100 minus the element's own size", () => {
  const el = createTextElement("a", 0, 1, 98);
  const moved = moveElementByArrowKey(el, -5, 5);
  assert.equal(moved.xPct, 0, "should clamp at the left edge, not go negative");
  assert.equal(moved.yPct, 100 - el.heightPct, "should clamp so the element's bottom edge never exceeds 100%");
});

test("resizeElementByArrowKey grows/shrinks from the element's own top-left corner", () => {
  const el = createShapeElement("a", 0, 20, 20, "rect");
  const grown = resizeElementByArrowKey(el, 3, -2, 2);
  assert.equal(grown.widthPct, el.widthPct + 3);
  assert.equal(grown.heightPct, el.heightPct - 2);
});

test("resizeElementByArrowKey never shrinks below minSizePct", () => {
  const el = createShapeElement("a", 0, 20, 20, "rect");
  const shrunk = resizeElementByArrowKey(el, -1000, -1000, 2);
  assert.equal(shrunk.widthPct, 2);
  assert.equal(shrunk.heightPct, 2);
});

test("resizeElementByArrowKey never grows past the stage edge from the element's fixed xPct/yPct", () => {
  const el = createShapeElement("a", 0, 90, 85, "rect");
  const grown = resizeElementByArrowKey(el, 1000, 1000, 2);
  assert.equal(grown.widthPct, 100 - el.xPct);
  assert.equal(grown.heightPct, 100 - el.yPct);
});

// Elite Editor slice: element duplicate + z-order (bring forward / send
// backward). Array order is paint order -- export.ts groups by page in
// input order and paints in that order -- so these pure helpers are the
// whole feature; EditPdfTool only wires them through setElements (undo).
test("duplicateElement appends an independent, offset copy on top of its page", () => {
  const original = patchElement([createTextElement("a", 0, 10, 10)], "a", {
    text: "Hello",
    bold: true,
  } as Partial<ReturnType<typeof createTextElement>>)[0];
  const other = createShapeElement("b", 0, 50, 50, "rect");
  const elements = [original, other];
  const next = duplicateElement(elements, "a", "a-copy");
  assert.equal(next.length, 3);
  const copy = next[2];
  assert.equal(copy.id, "a-copy", "duplicate is appended last (topmost on its page)");
  assert.equal(copy.pageIndex, 0);
  assert.equal(copy.xPct, 12);
  assert.equal(copy.yPct, 12);
  assert.ok(copy.type === "text" && copy.text === "Hello" && copy.bold === true);
  // Independence: patching the copy never touches the original.
  const patched = patchElement(next, "a-copy", { xPct: 90 });
  assert.equal(patched.find((item) => item.id === "a")?.xPct, 10);
  assert.equal(elements.length, 2, "input array is not mutated");
});

test("duplicateElement clamps the offset copy to the stage edge", () => {
  const el = createTextElement("a", 0, 95, 98);
  const copy = duplicateElement([el], "a", "a-copy")[1];
  assert.equal(copy.xPct, 100 - el.widthPct);
  assert.equal(copy.yPct, 100 - el.heightPct);
});

test("duplicateElement is a same-reference no-op for a missing or colliding id", () => {
  const elements = [createTextElement("a", 0, 10, 10)];
  assert.equal(duplicateElement(elements, "missing", "x"), elements);
  assert.equal(duplicateElement(elements, "a", "a"), elements);
});

test("moveElementZOrder swaps with the nearest same-page neighbour, skipping other pages", () => {
  const a = createTextElement("a", 0, 10, 10);
  const otherPage = createTextElement("x", 1, 10, 10);
  const b = createTextElement("b", 0, 20, 20);
  const c = createTextElement("c", 0, 30, 30);
  const elements = [a, otherPage, b, c];
  assert.deepEqual(
    moveElementZOrder(elements, "a", "forward").map((item) => item.id),
    ["b", "x", "a", "c"],
    "forward swaps past the interleaved other-page element without moving it",
  );
  assert.deepEqual(
    moveElementZOrder(elements, "c", "backward").map((item) => item.id),
    ["a", "x", "c", "b"],
  );
  assert.deepEqual(elements.map((item) => item.id), ["a", "x", "b", "c"], "input is not mutated");
});

test("moveElementZOrder at the same-page bound is a same-reference no-op", () => {
  const elements = [createTextElement("a", 0, 10, 10), createTextElement("b", 0, 20, 20)];
  assert.equal(moveElementZOrder(elements, "a", "backward"), elements);
  assert.equal(moveElementZOrder(elements, "b", "forward"), elements);
  assert.equal(moveElementZOrder(elements, "missing", "forward"), elements);
  assert.equal(canMoveElementZOrder(elements, "a", "backward"), false);
  assert.equal(canMoveElementZOrder(elements, "a", "forward"), true);
  assert.equal(canMoveElementZOrder(elements, "b", "forward"), false);
  assert.equal(canMoveElementZOrder(elements, "missing", "forward"), false);
});

// Guard: the UI wiring and the export paint-order assumption this slice
// relies on stay pinned, so a refactor cannot silently unwire the buttons
// or reorder export painting under them.
test("guard: EditPdfTool wires duplicate/z-order through setElements and export paints in array order", () => {
  const tool = readFileSync("components/pdf/EditPdfTool.tsx", "utf8");
  assert.match(tool, /duplicateElement\(elements, selectedElement\.id, newId\)/);
  assert.match(tool, /moveElementZOrder\(elements, selectedElement\.id, direction\)/);
  assert.match(tool, /aria-label="Duplicate element"/);
  assert.match(tool, /aria-label="Bring element forward"/);
  assert.match(tool, /aria-label="Send element backward"/);
  assert.match(tool, /canMoveElementZOrder\(elements, selectedElement\.id, "forward"\)/);
  assert.match(tool, /canMoveElementZOrder\(elements, selectedElement\.id, "backward"\)/);
  const exporter = readFileSync("lib/pdf/edit/export.ts", "utf8");
  assert.match(exporter, /list\.push\(element\)/, "export groups elements preserving input order");
  assert.match(exporter, /for \(const element of pageElements\)/, "export paints each page in array order");
});

// Elite Editor slice: placed image element (PNG/JPEG only). Pure validation
// + placement here; browser decode/normalize in placedImage.ts and export
// embed in export.ts are pinned by the guard test below and by
// tests/edit-pdf-export.test.ts respectively.
const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

test("sniffPlacedImageMimeType trusts magic bytes only, rejecting SVG/GIF/WebP/spoofed types", () => {
  assert.equal(sniffPlacedImageMimeType(PNG_HEADER), "image/png");
  assert.equal(sniffPlacedImageMimeType(JPEG_HEADER), "image/jpeg");
  // SVG is script-bearing XML, never a placed image here.
  assert.equal(sniffPlacedImageMimeType(new TextEncoder().encode("<svg xmlns=")), null);
  assert.equal(sniffPlacedImageMimeType(new TextEncoder().encode("GIF89a")), null);
  assert.equal(sniffPlacedImageMimeType(new TextEncoder().encode("RIFF....WEBP")), null);
  assert.equal(sniffPlacedImageMimeType(new Uint8Array([])), null);
  assert.equal(sniffPlacedImageMimeType(new Uint8Array([0x89, 0x50])), null);
});

test("validatePlacedImageFile enforces the size cap and format allowlist", () => {
  assert.deepEqual(validatePlacedImageFile(1024, PNG_HEADER), { ok: true, mimeType: "image/png" });
  assert.deepEqual(validatePlacedImageFile(1024, JPEG_HEADER), { ok: true, mimeType: "image/jpeg" });
  assert.equal(validatePlacedImageFile(0, PNG_HEADER).ok, false);
  assert.equal(validatePlacedImageFile(10 * 1024 * 1024 + 1, PNG_HEADER).ok, false);
  assert.equal(validatePlacedImageFile(1024, new TextEncoder().encode("<svg")).ok, false);
});

test("validatePlacedImageDimensions enforces dimension and megapixel caps", () => {
  assert.equal(validatePlacedImageDimensions(4032, 3024).ok, true);
  assert.equal(validatePlacedImageDimensions(6001, 10).ok, false);
  assert.equal(validatePlacedImageDimensions(6000, 6000).ok, false, "36MP exceeds the 24MP cap");
  assert.equal(validatePlacedImageDimensions(0, 100).ok, false);
  assert.equal(validatePlacedImageDimensions(100.5, 100).ok, false);
});

test("validatePlacedImageDataUrl rejects mime mismatch, empty and oversize payloads", () => {
  assert.equal(validatePlacedImageDataUrl("data:image/png;base64,abc", "image/png").ok, true);
  assert.equal(validatePlacedImageDataUrl("data:image/jpeg;base64,abc", "image/png").ok, false);
  assert.equal(validatePlacedImageDataUrl("data:image/svg+xml;base64,abc", "image/png").ok, false);
  assert.equal(validatePlacedImageDataUrl("data:image/png;base64,", "image/png").ok, false);
  assert.equal(
    validatePlacedImageDataUrl(`data:image/png;base64,${"a".repeat(8 * 1024 * 1024)}`, "image/png").ok,
    false,
  );
});

test("fitPlacedImagePlacement centers and preserves aspect on a portrait page", () => {
  // Square image on A4-ish portrait (612x792): width-limited at 40%.
  const square = fitPlacedImagePlacement(1000, 1000, 612, 792);
  assert.equal(square.widthPct, 40);
  assert.ok(Math.abs(square.heightPct - 40 * (612 / 792)) < 1e-9);
  assert.ok(Math.abs(square.xPct - 30) < 1e-9);
  assert.ok(Math.abs(square.yPct - (100 - square.heightPct) / 2) < 1e-9);
  // Tall image: height-limited at 40%, never overflowing the page.
  const tall = fitPlacedImagePlacement(500, 4000, 612, 792);
  assert.equal(tall.heightPct, 40);
  assert.ok(tall.widthPct < 40 && tall.xPct > 0 && tall.xPct + tall.widthPct < 100);
  // Wide image on a landscape page stays inside both bounds.
  const wide = fitPlacedImagePlacement(4000, 500, 792, 612);
  assert.ok(wide.widthPct <= 40 && wide.heightPct <= 40);
});

test("createImageElement fails closed on invalid payload or placement, and duplicates/z-orders like any element", () => {
  const image = { dataUrl: "data:image/jpeg;base64,abc", mimeType: "image/jpeg" as const, naturalWidth: 800, naturalHeight: 600 };
  const placement = { xPct: 30, yPct: 30, widthPct: 40, heightPct: 30 };
  const el = createImageElement("img-1", 2, placement, image);
  assert.ok(el && el.type === "image" && el.pageIndex === 2 && el.mimeType === "image/jpeg");
  assert.equal(createImageElement("x", 0, placement, { ...image, dataUrl: "data:image/svg+xml;base64,abc" }), null);
  assert.equal(createImageElement("x", 0, { ...placement, xPct: 90 }, image), null, "placement past the stage edge");
  assert.equal(createImageElement("x", 0, placement, { ...image, naturalWidth: 99999 }), null);
  const other = createTextElement("t", 2, 10, 10);
  const duplicated = duplicateElement([el!, other], "img-1", "img-2");
  assert.equal(duplicated.length, 3);
  assert.ok(duplicated[2].type === "image" && duplicated[2].dataUrl === image.dataUrl);
  assert.deepEqual(moveElementZOrder([el!, other], "img-1", "forward").map((item) => item.id), ["t", "img-1"]);
});

// Guard: wiring, decode normalization and export embed stay pinned so a
// refactor cannot silently unwire Add image, store raw picked bytes
// (EXIF/GPS leak), or drop the image at export.
test("guard: Add image wiring, normalized decode and export embed stay pinned", () => {
  const tool = readFileSync("components/pdf/EditPdfTool.tsx", "utf8");
  assert.match(tool, /aria-label="Add image to current page"/);
  assert.match(tool, /decodePlacedImageFile\(file\)/);
  assert.match(tool, /createImageElement\(/);
  assert.match(tool, /accept=\{PLACED_IMAGE_ACCEPT\}/);
  const decoder = readFileSync("lib/pdf/edit/placedImage.ts", "utf8");
  assert.match(decoder, /imageOrientation: "from-image"/);
  assert.match(decoder, /validatePlacedImageFile\(file\.size, header\)/);
  assert.match(decoder, /toDataURL/);
  assert.doesNotMatch(decoder, /fetch\(|XMLHttpRequest/, "placed images never leave the device");
  const view = readFileSync("components/pdf/edit/EditElementView.tsx", "utf8");
  assert.match(view, /element\.type === "image"/);
  const exporter = readFileSync("lib/pdf/edit/export.ts", "utf8");
  assert.match(exporter, /element\.type === "ink" \|\| element\.type === "image"/);
  assert.match(exporter, /doc\.embedJpg\(bytes\)/);
  assert.match(exporter, /validatePlacedImageDataUrl\(element\.dataUrl, element\.mimeType\)/);
});
