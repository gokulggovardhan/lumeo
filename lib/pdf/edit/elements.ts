// lib/pdf/edit/elements.ts
//
// Self-contained (no project-file imports) so this module can run directly
// under `node --experimental-strip-types` for tests, exactly like
// lib/pdf/pageOrganizer.ts and lib/pdf/textExtraction.ts do -- see those
// files' top comments for why a pure logic module in this codebase avoids
// importing other project files.
//
// Coordinates are percent of the rendered page (0-100), matching
// lib/sign/types.ts's PlacedElementBase -- zoom/resolution independent,
// converted to PDF points only at export time (lib/pdf/edit/export.ts).

export type ShapeKind = "rect" | "ellipse" | "line" | "highlight";

export type EditElementType = "text" | "shape" | "whiteout" | "ink" | "image";

export type EditElementBase = {
  id: string;
  pageIndex: number;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
};

export type TextEditElement = EditElementBase & {
  type: "text";
  text: string;
  fontSizePt: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Browser-session local font asset. Font bytes live outside history. */
  fontAssetId?: string;
  /** Human-readable inspected family name for history/UI semantics. */
  fontFamily?: string;
};

export type ShapeEditElement = EditElementBase & {
  type: "shape";
  shapeKind: ShapeKind;
  color: string;
  opacity: number;
};

export type WhiteoutEditElement = EditElementBase & {
  type: "whiteout";
  color: "white" | "black";
};

export type InkEditElement = EditElementBase & {
  type: "ink";
  pngDataUrl: string;
};

// Elite Editor slice (placed image): PNG/JPEG only. dataUrl is the
// browser-normalized re-encode (see lib/pdf/edit/placedImage.ts), never the
// raw picked file, so EXIF/GPS metadata and CMYK/EXIF-orientation surprises
// cannot reach preview or export. naturalWidth/naturalHeight are the
// normalized pixel dimensions, kept for aspect math and honest labelling.
export type PlacedImageMimeType = "image/png" | "image/jpeg";

export type ImageEditElement = EditElementBase & {
  type: "image";
  dataUrl: string;
  mimeType: PlacedImageMimeType;
  naturalWidth: number;
  naturalHeight: number;
};

export type EditElement =
  | TextEditElement
  | ShapeEditElement
  | WhiteoutEditElement
  | InkEditElement
  | ImageEditElement;

const DEFAULT_TEXT_WIDTH_PCT = 20;
const DEFAULT_TEXT_HEIGHT_PCT = 4;
const DEFAULT_FONT_SIZE_PT = 14;
const DEFAULT_SHAPE_WIDTH_PCT = 18;
const DEFAULT_SHAPE_HEIGHT_PCT = 10;
const DEFAULT_WHITEOUT_WIDTH_PCT = 20;
const DEFAULT_WHITEOUT_HEIGHT_PCT = 6;
const HIGHLIGHT_OPACITY = 0.35;
const SHAPE_OPAQUE = 1;

export function createTextElement(id: string, pageIndex: number, xPct: number, yPct: number): TextEditElement {
  return {
    id,
    type: "text",
    pageIndex,
    xPct,
    yPct,
    widthPct: DEFAULT_TEXT_WIDTH_PCT,
    heightPct: DEFAULT_TEXT_HEIGHT_PCT,
    text: "",
    fontSizePt: DEFAULT_FONT_SIZE_PT,
    color: "#12141a",
    bold: false,
    italic: false,
    underline: false,
  };
}

export function createShapeElement(
  id: string,
  pageIndex: number,
  xPct: number,
  yPct: number,
  shapeKind: ShapeKind,
): ShapeEditElement {
  return {
    id,
    type: "shape",
    pageIndex,
    xPct,
    yPct,
    widthPct: DEFAULT_SHAPE_WIDTH_PCT,
    heightPct: shapeKind === "line" ? 0.5 : DEFAULT_SHAPE_HEIGHT_PCT,
    shapeKind,
    color: shapeKind === "highlight" ? "#ffe066" : "#e03131",
    opacity: shapeKind === "highlight" ? HIGHLIGHT_OPACITY : SHAPE_OPAQUE,
  };
}

export function createWhiteoutElement(
  id: string,
  pageIndex: number,
  xPct: number,
  yPct: number,
  color: "white" | "black" = "white",
): WhiteoutEditElement {
  return {
    id,
    type: "whiteout",
    pageIndex,
    xPct,
    yPct,
    widthPct: DEFAULT_WHITEOUT_WIDTH_PCT,
    heightPct: DEFAULT_WHITEOUT_HEIGHT_PCT,
    color,
  };
}

export function createInkElement(
  id: string,
  pageIndex: number,
  xPct: number,
  yPct: number,
  widthPct: number,
  heightPct: number,
  pngDataUrl: string,
): InkEditElement {
  return { id, type: "ink", pageIndex, xPct, yPct, widthPct, heightPct, pngDataUrl };
}

// --- Placed image validation + placement (pure; decode lives in
// lib/pdf/edit/placedImage.ts, export embed in lib/pdf/edit/export.ts) ---
//
// Caps are a memory/privacy bound, not a quality claim: the data URL is
// retained in undo snapshots (shared string reference, not copied bytes),
// and a phone-sized decode must not exhaust a mobile tab. Anything above a
// cap is rejected with a user-readable reason, never silently downscaled
// past the stated normalization or dropped at export.
export const MAX_PLACED_IMAGE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PLACED_IMAGE_DIMENSION_PX = 6000;
export const MAX_PLACED_IMAGE_PIXELS = 24_000_000;
export const MAX_PLACED_IMAGE_NORMALIZED_DIMENSION_PX = 2048;
export const MAX_PLACED_IMAGE_DATA_URL_CHARS = 8 * 1024 * 1024;
export const PLACED_IMAGE_ACCEPT = "image/png,image/jpeg,.png,.jpg,.jpeg";

export type PlacedImageValidation =
  | { ok: true; mimeType: PlacedImageMimeType }
  | { ok: false; error: string };

export type PlacedImageCheck = { ok: true } | { ok: false; error: string };

// Magic-byte sniffing only: the declared MIME type and file extension are
// attacker/user-controlled and are never trusted. SVG (script-bearing),
// GIF/WebP/HEIC and everything else fail closed here even if a picker
// filter was bypassed.
export function sniffPlacedImageMimeType(header: Uint8Array): PlacedImageMimeType | null {
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (header.length >= pngSignature.length && pngSignature.every((byte, i) => header[i] === byte)) {
    return "image/png";
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export function validatePlacedImageFile(fileSizeBytes: number, header: Uint8Array): PlacedImageValidation {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    return { ok: false, error: "That image file is empty. Choose a PNG or JPEG image." };
  }
  if (fileSizeBytes > MAX_PLACED_IMAGE_FILE_BYTES) {
    return { ok: false, error: "That image is larger than 10 MB. Choose a smaller PNG or JPEG image." };
  }
  const mimeType = sniffPlacedImageMimeType(header);
  if (!mimeType) {
    return { ok: false, error: "Only PNG and JPEG images can be placed. SVG, GIF, WebP and HEIC are not supported here." };
  }
  return { ok: true, mimeType };
}

export function validatePlacedImageDimensions(widthPx: number, heightPx: number): PlacedImageCheck {
  if (
    !Number.isInteger(widthPx) || !Number.isInteger(heightPx) || widthPx <= 0 || heightPx <= 0 ||
    widthPx > MAX_PLACED_IMAGE_DIMENSION_PX || heightPx > MAX_PLACED_IMAGE_DIMENSION_PX ||
    widthPx * heightPx > MAX_PLACED_IMAGE_PIXELS
  ) {
    return {
      ok: false,
      error: "That image is too large to place safely in this browser. Choose an image up to 6000 x 6000 pixels and 24 megapixels.",
    };
  }
  return { ok: true };
}

// Validates a normalized data URL before it becomes an element and again
// before export embed, so a corrupt/mismatched payload fails closed with a
// message instead of degrading into a silently skipped export page.
export function validatePlacedImageDataUrl(dataUrl: string, mimeType: PlacedImageMimeType): PlacedImageCheck {
  const prefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(prefix) || dataUrl.length <= prefix.length) {
    return { ok: false, error: "That image could not be read. Choose a PNG or JPEG image and try again." };
  }
  if (dataUrl.length > MAX_PLACED_IMAGE_DATA_URL_CHARS) {
    return { ok: false, error: "That image is too large to place after processing. Choose a smaller image, or a JPEG instead of a PNG." };
  }
  return { ok: true };
}

// Initial placement: centered, aspect-preserved, fitted inside 40% x 40% of
// the page. Percent coordinates are per-axis, so the page aspect ratio must
// enter the math or a square image would place stretched on a portrait page.
export function fitPlacedImagePlacement(
  naturalWidth: number,
  naturalHeight: number,
  pageWidth: number,
  pageHeight: number,
): { xPct: number; yPct: number; widthPct: number; heightPct: number } {
  const maxWidthPct = 40;
  const maxHeightPct = 40;
  const imageAspect = naturalWidth / naturalHeight;
  const pageAspect = pageWidth / pageHeight;
  // heightPct for a given widthPct, preserving visual aspect.
  const heightForWidth = (widthPct: number) => (widthPct * pageAspect) / imageAspect;
  let widthPct = maxWidthPct;
  let heightPct = heightForWidth(widthPct);
  if (heightPct > maxHeightPct) {
    heightPct = maxHeightPct;
    widthPct = (heightPct * imageAspect) / pageAspect;
  }
  return {
    xPct: (100 - widthPct) / 2,
    yPct: (100 - heightPct) / 2,
    widthPct,
    heightPct,
  };
}

// Returns null (fail closed) for any invalid payload/dimension/placement;
// the caller surfaces the matching validate* error and adds no element and
// no undo step.
export function createImageElement(
  id: string,
  pageIndex: number,
  placement: { xPct: number; yPct: number; widthPct: number; heightPct: number },
  image: { dataUrl: string; mimeType: PlacedImageMimeType; naturalWidth: number; naturalHeight: number },
): ImageEditElement | null {
  if (!validatePlacedImageDataUrl(image.dataUrl, image.mimeType).ok) return null;
  if (!validatePlacedImageDimensions(image.naturalWidth, image.naturalHeight).ok) return null;
  const { xPct, yPct, widthPct, heightPct } = placement;
  if (
    ![xPct, yPct, widthPct, heightPct].every(Number.isFinite) ||
    widthPct <= 0 || heightPct <= 0 || xPct < 0 || yPct < 0 || xPct + widthPct > 100 || yPct + heightPct > 100
  ) {
    return null;
  }
  return { id, type: "image", pageIndex, xPct, yPct, widthPct, heightPct, ...image };
}

export function canResizeElement(element: EditElement): boolean {
  return element.type !== "ink";
}

export function isLineShape(element: EditElement): boolean {
  return element.type === "shape" && element.shapeKind === "line";
}

export function patchElement(elements: EditElement[], id: string, patch: Partial<EditElement>): EditElement[] {
  return elements.map((item) => (item.id === id ? ({ ...item, ...patch } as EditElement) : item));
}

export function deleteElement(elements: EditElement[], id: string): EditElement[] {
  return elements.filter((item) => item.id !== id);
}

export function elementsForPage(elements: EditElement[], pageIndex: number): EditElement[] {
  return elements.filter((item) => item.pageIndex === pageIndex);
}

function clampPct(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Elite Editor slice (duplicate + z-order): array order IS paint order.
// export.ts groups elements by page preserving input order and paints each
// page's list in that order, so a later element paints on top of an earlier
// one on the same page. Duplicate/z-order therefore need no export change:
// they only produce a new elements array for the existing undo snapshot.
export type ElementZOrderDirection = "forward" | "backward";

const DUPLICATE_OFFSET_PCT = 2;

// Returns a new array with an independent copy of the element appended
// (topmost on its page), offset so it does not exactly cover the original
// and clamped to the stage the same way arrow-key moves clamp. A missing
// id or a colliding newId is a no-op returning the SAME array reference,
// so callers can skip pushing an empty undo step.
export function duplicateElement(elements: EditElement[], id: string, newId: string): EditElement[] {
  const source = elements.find((item) => item.id === id);
  if (!source || elements.some((item) => item.id === newId)) return elements;
  const copy: EditElement = {
    ...source,
    id: newId,
    xPct: clampPct(source.xPct + DUPLICATE_OFFSET_PCT, 0, Math.max(0, 100 - source.widthPct)),
    yPct: clampPct(source.yPct + DUPLICATE_OFFSET_PCT, 0, Math.max(0, 100 - source.heightPct)),
  };
  return [...elements, copy];
}

function zOrderSwapIndex(elements: EditElement[], id: string, direction: ElementZOrderDirection): number {
  const index = elements.findIndex((item) => item.id === id);
  if (index < 0) return -1;
  const step = direction === "forward" ? 1 : -1;
  // Nearest neighbour on the SAME page only: elements of other pages are
  // interleaved in this array and must never be swapped across pages.
  for (let i = index + step; i >= 0 && i < elements.length; i += step) {
    if (elements[i].pageIndex === elements[index].pageIndex) return i;
  }
  return -1;
}

export function canMoveElementZOrder(
  elements: EditElement[],
  id: string,
  direction: ElementZOrderDirection,
): boolean {
  return zOrderSwapIndex(elements, id, direction) >= 0;
}

// "forward" swaps with the next same-page element (painted later, on top);
// "backward" swaps with the previous one. At the bound (or for a missing
// id) returns the SAME array reference -- no empty undo step.
export function moveElementZOrder(
  elements: EditElement[],
  id: string,
  direction: ElementZOrderDirection,
): EditElement[] {
  const index = elements.findIndex((item) => item.id === id);
  const swapIndex = zOrderSwapIndex(elements, id, direction);
  if (index < 0 || swapIndex < 0) return elements;
  const next = [...elements];
  [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
  return next;
}

// Phase 9.3 keyboard-editing hardening: computes the new position for one
// Arrow-key move step, clamped the same way EditElementView.tsx's own
// pointer-drag already clamps a move (never past the stage edge, in either
// direction) -- a pure function so the clamping logic itself has a
// regression test independent of any DOM/pointer-event harness (this
// project has none for components).
export function moveElementByArrowKey(
  element: Pick<EditElementBase, "xPct" | "yPct" | "widthPct" | "heightPct">,
  dxPct: number,
  dyPct: number,
): { xPct: number; yPct: number } {
  return {
    xPct: clampPct(element.xPct + dxPct, 0, 100 - element.widthPct),
    yPct: clampPct(element.yPct + dyPct, 0, 100 - element.heightPct),
  };
}

// Companion to moveElementByArrowKey for Shift+Arrow: grows/shrinks from the
// element's own top-left corner (xPct/yPct fixed), mirroring the existing
// pointer-drag resize handle's "end" behavior in EditElementView.tsx exactly
// -- same floor (minSizePct) and same "never past the stage edge" ceiling.
export function resizeElementByArrowKey(
  element: Pick<EditElementBase, "xPct" | "yPct" | "widthPct" | "heightPct">,
  dxPct: number,
  dyPct: number,
  minSizePct: number,
): { widthPct: number; heightPct: number } {
  return {
    widthPct: clampPct(element.widthPct + dxPct, minSizePct, 100 - element.xPct),
    heightPct: clampPct(element.heightPct + dyPct, minSizePct, 100 - element.yPct),
  };
}
