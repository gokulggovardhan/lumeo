"use client";

// components/pdf/edit/EditElementView.tsx
//
// One placed element (text/shape/whiteout/ink/image) on the edit stage. Adapted
// from components/pdf/sign/PlacedElementView.tsx's drag/resize pointer math,
// extended to 2D resize (both width and height, since a rectangle needs
// both dimensions -- PlacedElementView's text-like branch only ever resized
// width) and line-endpoint dragging for line shapes. Ink elements are
// move + delete only, matching the design spec.
//
// Same perf approach as PlacedElementView: drag/resize write straight to
// the DOM node's style on every pointermove, and only call onChange once
// at gesture end, so dragging stays smooth regardless of how many other
// elements are on the page.

import { memo, useRef } from "react";
import { canResizeElement, isLineShape, moveElementByArrowKey, resizeElementByArrowKey, type EditElement } from "@/lib/pdf/edit/elements";
import { pickHorizontalAlign, pickVerticalPlacement } from "@/lib/pdf/edit/floatingControlPlacement";

// Phase 9.3: keyboard-editing hardening -- Arrow keys move, Shift+Arrow
// resizes, matching CropRectView.tsx's own MOVE_STEP_PCT precedent (this
// component's step is intentionally NOT Shift-scaled the way CropRectView's
// is, since Shift here is already spoken for by resize).
const KEY_STEP_PCT = 1;

const MIN_SIZE_PCT = 2;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type LiveGeometry = { xPct: number; yPct: number; widthPct: number; heightPct: number };

// Phase 10: memoized so dragging/resizing/selecting ONE element doesn't
// force React to reconcile every other placed element on the page. The
// parent's (EditPdfTool.tsx) per-item inline callbacks, built fresh inside
// its .map(), still compare stable across renders where they're unchanged:
// this project's React Compiler auto-memoizes them by their closed-over
// dependencies (element.id, setElements, setSelectedId), so no manual
// useCallback/ref-caching is needed here.
function EditElementViewImpl({
  element,
  selected,
  stageRef,
  onSelect,
  onChange,
  onDelete,
  onTextChange,
  pixelsPerPoint,
  fontFamilyCss,
  customFontIssue,
}: {
  element: EditElement;
  selected: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onSelect: () => void;
  onChange: (patch: Partial<EditElement>) => void;
  onDelete: () => void;
  onTextChange: (text: string) => void;
  // Converts a PDF point (the unit `element.fontSizePt` is stored in, and
  // the unit lib/pdf/edit/export.ts draws text at) into the CSS pixels the
  // on-screen textarea should render at, so the editor stays WYSIWYG with
  // the exported PDF. Computed once in EditPdfTool.tsx from the rendered
  // page's pixel dimensions vs. its real point dimensions.
  pixelsPerPoint: number;
  fontFamilyCss?: string;
  customFontIssue?: string | null;
}) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<LiveGeometry | null>(null);
  // Phase 10.3: the stage's bounding rect is captured ONCE per gesture (at
  // pointerdown/resize-start) and reused for every pointermove of that same
  // gesture, instead of re-querying getBoundingClientRect() on each move.
  // Querying it per-move forces a synchronous layout read every event --
  // and since applyLiveStyle below writes to this same element's inline
  // style on every move too, each move's rect query would otherwise flush
  // the PREVIOUS move's pending layout (write-then-read thrashing), on top
  // of the query's own cost. The stage doesn't resize/scroll mid-gesture,
  // so one measurement per gesture is exact.
  const dragRef = useRef<{ startX: number; startY: number; originXPct: number; originYPct: number; rect: DOMRect } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    originWidthPct: number;
    originHeightPct: number;
    originXPct: number;
    originYPct: number;
    // Which endpoint is being dragged, for line shapes -- "end" resizes via
    // the normal corner handle (adjusts width/height from the start point),
    // "start" instead moves the origin point too so the opposite endpoint
    // stays fixed.
    endpoint: "start" | "end";
    rect: DOMRect;
  } | null>(null);

  function getStageRect() {
    return stageRef.current?.getBoundingClientRect() ?? null;
  }

  function ensureLive(): LiveGeometry {
    if (!liveRef.current) {
      liveRef.current = { xPct: element.xPct, yPct: element.yPct, widthPct: element.widthPct, heightPct: element.heightPct };
    }
    return liveRef.current;
  }

  function applyLiveStyle(live: LiveGeometry) {
    const node = nodeRef.current;
    if (!node) return;
    node.style.left = `${live.xPct}%`;
    node.style.top = `${live.yPct}%`;
    node.style.width = `${live.widthPct}%`;
    node.style.height = `${live.heightPct}%`;
  }

  function commitLive() {
    const live = liveRef.current;
    liveRef.current = null;
    if (!live) return;
    onChange(live);
  }

  function handleBodyPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).dataset.handle) return;
    const rect = getStageRect();
    if (!rect) return;
    onSelect();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startY: event.clientY, originXPct: element.xPct, originYPct: element.yPct, rect };
  }

  function handleBodyPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaXPct = ((event.clientX - drag.startX) / drag.rect.width) * 100;
    const deltaYPct = ((event.clientY - drag.startY) / drag.rect.height) * 100;
    const live = ensureLive();
    live.xPct = clamp(drag.originXPct + deltaXPct, 0, 100 - live.widthPct);
    live.yPct = clamp(drag.originYPct + deltaYPct, 0, 100 - live.heightPct);
    applyLiveStyle(live);
  }

  function handleBodyPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current) {
      dragRef.current = null;
      commitLive();
    }
    (event.target as HTMLElement).releasePointerCapture(event.pointerId);
  }

  function handleResizeStart(event: React.PointerEvent<HTMLDivElement>, endpoint: "start" | "end") {
    event.stopPropagation();
    const rect = getStageRect();
    if (!rect) return;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    resizeRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originWidthPct: element.widthPct,
      originHeightPct: element.heightPct,
      originXPct: element.xPct,
      originYPct: element.yPct,
      endpoint,
      rect,
    };
  }

  function handleResizeMove(event: React.PointerEvent<HTMLDivElement>) {
    const resize = resizeRef.current;
    if (!resize) return;
    const deltaXPct = ((event.clientX - resize.startX) / resize.rect.width) * 100;
    const deltaYPct = ((event.clientY - resize.startY) / resize.rect.height) * 100;
    const live = ensureLive();

    if (resize.endpoint === "start") {
      // Dragging the line's start point: the opposite corner (origin +
      // original width/height) stays fixed, so both origin and size shift.
      const fixedX = resize.originXPct + resize.originWidthPct;
      const fixedY = resize.originYPct + resize.originHeightPct;
      const nextX = clamp(resize.originXPct + deltaXPct, 0, 100);
      const nextY = clamp(resize.originYPct + deltaYPct, 0, 100);
      const widthPct = Math.max(MIN_SIZE_PCT, Math.abs(fixedX - nextX));
      const heightPct = Math.max(MIN_SIZE_PCT, Math.abs(fixedY - nextY));
      live.widthPct = widthPct;
      live.heightPct = heightPct;
      // Re-derive xPct/yPct from the FLOORED width/height so the fixed corner
      // (fixedX, fixedY) stays truly pinned once the MIN_SIZE_PCT floor kicks
      // in -- which happens almost immediately for a freshly-created line,
      // since default heightPct is 0.5, already below the 2% floor.
      //
      // When the drag point hasn't crossed the fixed corner (nextX <= fixedX),
      // the fixed corner is the box's right edge, so xPct = fixedX - widthPct
      // keeps xPct + widthPct === fixedX exactly, even after flooring.
      // When the drag point has crossed past the fixed corner (nextX > fixedX),
      // the fixed corner is the box's LEFT edge instead, so xPct = fixedX
      // keeps it pinned there while the box grows in the other direction.
      // (A naive unconditional `fixedX - widthPct` breaks this crossover case.)
      live.xPct = nextX <= fixedX ? fixedX - widthPct : fixedX;
      live.yPct = nextY <= fixedY ? fixedY - heightPct : fixedY;
    } else {
      live.widthPct = clamp(resize.originWidthPct + deltaXPct, MIN_SIZE_PCT, 100 - resize.originXPct);
      live.heightPct = clamp(resize.originHeightPct + deltaYPct, MIN_SIZE_PCT, 100 - resize.originYPct);
    }
    applyLiveStyle(live);
  }

  function handleResizeEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (resizeRef.current) {
      resizeRef.current = null;
      commitLive();
    }
    (event.target as HTMLElement).releasePointerCapture(event.pointerId);
  }

  const resizable = canResizeElement(element);
  const isLine = isLineShape(element);
  // Phase 29: computed once, reused by the delete pill's own placement
  // classes below -- see floatingControlPlacement.ts for the math.
  const deletePillVerticalPlacement = pickVerticalPlacement(element.yPct, element.yPct + element.heightPct);
  const deletePillHorizontalAlign = pickHorizontalAlign(element.xPct, element.xPct + element.widthPct);

  function handleTextStyleShortcut(event: React.KeyboardEvent<HTMLElement>): boolean {
    if (element.type !== "text" || (!event.ctrlKey && !event.metaKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    if (key !== "b" && key !== "i" && key !== "u") return false;

    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return true;

    // A local font is an exact uploaded face. Synthesizing bold or italic
    // would break that fidelity contract, so keyboard commands obey the same
    // guard as the disabled inspector buttons. Underline is independent of
    // font identity and remains safe.
    if (element.fontAssetId && (key === "b" || key === "i")) return true;
    if (key === "b") onChange({ bold: !element.bold });
    else if (key === "i") onChange({ italic: !element.italic });
    else onChange({ underline: !element.underline });
    return true;
  }

  // Arrow keys move; Shift+Arrow resizes (only when this element supports
  // resizing at all -- see canResizeElement, false for ink). Delete/
  // Backspace is unchanged. Both move and resize commit immediately (via
  // onChange), unlike the pointer-drag gestures above which only commit at
  // gesture end -- a single keypress IS the whole gesture here, so there's
  // no live-drag frame to batch.
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (handleTextStyleShortcut(event)) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      onDelete();
      return;
    }
    const forward = event.key === "ArrowRight";
    const backward = event.key === "ArrowLeft";
    const down = event.key === "ArrowDown";
    const up = event.key === "ArrowUp";
    if (!forward && !backward && !down && !up) return;
    event.preventDefault();
    event.stopPropagation();
    const dxPct = forward ? KEY_STEP_PCT : backward ? -KEY_STEP_PCT : 0;
    const dyPct = down ? KEY_STEP_PCT : up ? -KEY_STEP_PCT : 0;
    if (event.shiftKey) {
      if (!resizable) return;
      onChange(resizeElementByArrowKey(element, dxPct, dyPct, MIN_SIZE_PCT));
    } else {
      onChange(moveElementByArrowKey(element, dxPct, dyPct));
    }
  }

  return (
    <div
      ref={nodeRef}
      role="button"
      tabIndex={0}
      aria-label={`${element.type} element. Arrow keys move${resizable ? ", Shift+Arrow resizes" : ""}, Delete removes${element.type === "text" ? ", Ctrl or Command plus B, I, or U formats" : ""}.`}
      onFocus={onSelect}
      onPointerDown={handleBodyPointerDown}
      onPointerMove={(event) => {
        handleBodyPointerMove(event);
        handleResizeMove(event);
      }}
      onPointerUp={(event) => {
        handleBodyPointerUp(event);
        handleResizeEnd(event);
      }}
      onPointerCancel={(event) => {
        handleBodyPointerUp(event);
        handleResizeEnd(event);
      }}
      onKeyDown={handleKeyDown}
      className={`absolute touch-none select-none ${selected ? "z-20" : "z-10"} cursor-grab active:cursor-grabbing`}
      style={{ left: `${element.xPct}%`, top: `${element.yPct}%`, width: `${element.widthPct}%`, height: `${element.heightPct}%` }}
    >
      {element.type === "text" ? (
        <textarea
          value={element.text}
          onChange={(event) => onTextChange(event.target.value)}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (!handleTextStyleShortcut(event)) event.stopPropagation();
          }}
          placeholder="Type here"
          aria-invalid={customFontIssue ? true : undefined}
          title={customFontIssue ?? undefined}
          data-edit-local-font-active={element.fontAssetId ? "true" : "false"}
          data-edit-local-font-id={element.fontAssetId ?? undefined}
          // lumeo-page-overlay-input opts this out of the app-chrome input
          // styling in globals.css. Without it, that rule's themed
          // --surface-input beat this bg-transparent on specificity and
          // painted a dark box behind the element's own dark ink -- and on
          // phones also forced 16px/44px over the page-matched size.
          className={`lumeo-page-overlay-input h-full w-full resize-none rounded-sm bg-transparent px-1 outline-none ${selected ? "ring-2 ring-[var(--lumeo-gold)]" : "hover:ring-1 hover:ring-[var(--text-primary)]/20"}`}
          style={{
            fontSize: `${element.fontSizePt * pixelsPerPoint}px`,
            fontFamily: fontFamilyCss ? `"${fontFamilyCss}"` : undefined,
            lineHeight: 1.15,
            color: element.color,
            fontWeight: element.bold ? 700 : 400,
            fontStyle: element.italic ? "italic" : "normal",
            textDecoration: element.underline ? "underline" : "none",
          }}
        />
      ) : element.type === "ink" || element.type === "image" ? (
        <div className={`h-full w-full rounded-sm ${selected ? "ring-2 ring-[var(--lumeo-gold)]" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={element.type === "ink" ? element.pngDataUrl : element.dataUrl}
            alt={element.type === "ink" ? "Ink stroke" : "Placed image"}
            className="h-full w-full select-none"
            draggable={false}
          />
        </div>
      ) : element.type === "whiteout" ? (
        // Phase 11: semi-transparent WHILE selected/being positioned (so the
        // content it's about to cover stays visible -- "show exactly what
        // will be hidden"), full opacity once deselected so it previews the
        // actual export result. Screen-only: lib/pdf/edit/export.ts draws
        // the real, fully-opaque whiteout at export time regardless of this.
        <div
          className={`h-full w-full rounded-sm ${selected ? "ring-2 ring-[var(--lumeo-gold)]" : "hover:ring-1 hover:ring-[var(--text-primary)]/20"}`}
          style={{ backgroundColor: element.color === "white" ? "#ffffff" : "#000000", opacity: selected ? 0.55 : 1 }}
        />
      ) : isLine ? (
        <svg className="h-full w-full overflow-visible" style={{ pointerEvents: "none" }}>
          <line x1="0" y1="0" x2="100%" y2="100%" stroke={element.color} strokeWidth={2} strokeOpacity={element.opacity} />
        </svg>
      ) : (
        <div
          className={`h-full w-full rounded-sm ${selected ? "ring-2 ring-[var(--lumeo-gold)]" : "hover:ring-1 hover:ring-[var(--text-primary)]/20"}`}
          style={{
            backgroundColor: element.color,
            opacity: element.opacity,
            borderRadius: element.shapeKind === "ellipse" ? "50%" : undefined,
          }}
        />
      )}

      {selected ? (
        <>
          {/* Phase 29: floats above the element by default -- but for an
              element placed near the top edge of the page, "-top-9" (36px
              above) can land partly or fully outside the stage's own
              clipped bounds, making the delete control unreachable. Flips
              to below when there isn't room above (and clamps to the
              element's own left/right edge instead of centering, for the
              same reason near the left/right edges) -- pure percent-space
              math (lib/pdf/edit/floatingControlPlacement.ts), no stage
              measurement needed. */}
          <div
            className={`absolute flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--text-primary)]/14 bg-[var(--atelier-surface-1)]/96 px-1.5 py-1 shadow-lg ${
              deletePillVerticalPlacement === "above" ? "-top-9" : "-bottom-9"
            } ${
              deletePillHorizontalAlign === "start" ? "left-0" : deletePillHorizontalAlign === "end" ? "right-0" : "left-1/2 -translate-x-1/2"
            }`}
          >
            <button
              type="button"
              data-handle="delete"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
              aria-label="Delete"
              title="Delete (Backspace)"
              // Phase 13: was h-6 w-6 (24px) -- inconsistent with every other
              // interactive control in this tool (44px primary controls from
              // #214, 36px secondary/floating controls from #212). Bumped to
              // 32px (deliberately still short of 36/44 -- this sits directly
              // beside the much smaller resize-grip handles below, and a
              // destructive action benefits from being reachable without
              // being the most visually dominant element in the cluster) and
              // given the same focus-visible ring convention as everything
              // else, in the danger color to match its own visual language.
              className="grid h-8 w-8 place-items-center rounded-full text-xs text-[var(--text-danger)]/80 transition hover:bg-[var(--text-danger)]/10 hover:text-[var(--text-danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text-danger)]"
            >
              ✕
            </button>
          </div>

          {/* Phase 29: the visible grip stays the same small 14px dot (an
              intentional, deliberately-not-huge design choice) -- but it now
              sits centered inside a 36px invisible hit target, the standard
              "small visual, big touch target" pattern. onPointerDown/
              data-handle live on the WRAPPER, not the dot, so the larger
              area is what actually captures the gesture; handleResizeStart
              only ever reads event.clientX/clientY (never the event
              target's own geometry), so this is a pure DOM-structure change
              with zero effect on the drag math itself. */}
          {resizable && isLine ? (
            <>
              <div
                data-handle="resize-start"
                onPointerDown={(event) => handleResizeStart(event, "start")}
                className="absolute -left-[18px] -top-[18px] grid h-9 w-9 cursor-move place-items-center"
              >
                <div className="h-3.5 w-3.5 rounded-full border-2 border-[var(--lumeo-gold)] bg-[var(--atelier-surface-1)]" />
              </div>
              <div
                data-handle="resize-end"
                onPointerDown={(event) => handleResizeStart(event, "end")}
                className="absolute -bottom-[18px] -right-[18px] grid h-9 w-9 cursor-move place-items-center"
              >
                <div className="h-3.5 w-3.5 rounded-full border-2 border-[var(--lumeo-gold)] bg-[var(--atelier-surface-1)]" />
              </div>
            </>
          ) : resizable ? (
            <div
              data-handle="resize-end"
              onPointerDown={(event) => handleResizeStart(event, "end")}
              className="absolute -bottom-[18px] -right-[18px] grid h-9 w-9 cursor-nwse-resize place-items-center"
            >
              <div className="h-3.5 w-3.5 rounded-full border-2 border-[var(--lumeo-gold)] bg-[var(--atelier-surface-1)]" />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export const EditElementView = memo(EditElementViewImpl);
