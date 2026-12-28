// lib/pdf/edit/placedImage.ts
//
// Browser-only decode + normalization for a user-picked placed image
// (Elite Editor image element). Everything stays on-device: the file is
// read locally, decoded locally, re-encoded locally, and only the resulting
// data URL enters element state. Nothing is uploaded.
//
// Why re-encode instead of storing the picked file's bytes:
// - EXIF orientation is applied by the browser decoder, so preview and
//   pdf-lib export (which ignores EXIF) agree on orientation.
// - EXIF/GPS and other metadata are stripped, so placing a photo cannot
//   leak location metadata into the exported PDF.
// - CMYK/progressive JPEG variants are normalized to a plain sRGB JPEG and
//   PNG alpha is preserved, so export embed (embedPng/embedJpg) sees only
//   the two shapes it supports.
// - Longest side is capped, bounding undo-snapshot and export size.
// Animated PNGs place their first frame only; that is stated in the PR,
// not silently promised otherwise.

import {
  MAX_PLACED_IMAGE_NORMALIZED_DIMENSION_PX,
  validatePlacedImageDataUrl,
  validatePlacedImageDimensions,
  validatePlacedImageFile,
  type PlacedImageMimeType,
} from "./elements";

export type DecodedPlacedImage = {
  dataUrl: string;
  mimeType: PlacedImageMimeType;
  naturalWidth: number;
  naturalHeight: number;
};

export type DecodePlacedImageResult =
  | { ok: true; image: DecodedPlacedImage }
  | { ok: false; error: string };

const JPEG_REENCODE_QUALITY = 0.9;

async function decodeBitmap(
  file: File,
): Promise<{ bitmap: ImageBitmap | HTMLImageElement; release: () => void }> {
  // createImageBitmap with imageOrientation:"from-image" applies EXIF
  // orientation during decode where supported; the <img> fallback relies on
  // the browser's default EXIF-aware image rendering. Either way the canvas
  // re-encode below bakes the orientation into the pixels.
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { bitmap, release: () => bitmap.close() };
  } catch {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    // Revoke only after the caller has drawn: revoking immediately after
    // decode() is not guaranteed to keep the pixels drawable everywhere.
    return { bitmap: img, release: () => URL.revokeObjectURL(objectUrl) };
  }
}

export async function decodePlacedImageFile(file: File): Promise<DecodePlacedImageResult> {
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const fileCheck = validatePlacedImageFile(file.size, header);
  if (!fileCheck.ok) return fileCheck;
  const mimeType = fileCheck.mimeType;

  let decoded: { bitmap: ImageBitmap | HTMLImageElement; release: () => void };
  try {
    decoded = await decodeBitmap(file);
  } catch {
    return { ok: false, error: "That image could not be read. Choose a PNG or JPEG image and try again." };
  }

  const { bitmap } = decoded;
  try {
    const sourceWidth = "naturalWidth" in bitmap ? bitmap.naturalWidth : bitmap.width;
    const sourceHeight = "naturalHeight" in bitmap ? bitmap.naturalHeight : bitmap.height;
    const dimensionCheck = validatePlacedImageDimensions(sourceWidth, sourceHeight);
    if (!dimensionCheck.ok) return dimensionCheck;

    const scale = Math.min(
      1,
      MAX_PLACED_IMAGE_NORMALIZED_DIMENSION_PX / Math.max(sourceWidth, sourceHeight),
    );
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      return { ok: false, error: "That image could not be processed in this browser. Try a smaller image." };
    }
    context.drawImage(bitmap, 0, 0, width, height);
    const dataUrl =
      mimeType === "image/png"
        ? canvas.toDataURL("image/png")
        : canvas.toDataURL("image/jpeg", JPEG_REENCODE_QUALITY);

    const dataUrlCheck = validatePlacedImageDataUrl(dataUrl, mimeType);
    if (!dataUrlCheck.ok) return dataUrlCheck;
    return { ok: true, image: { dataUrl, mimeType, naturalWidth: width, naturalHeight: height } };
  } finally {
    decoded.release();
  }
}
