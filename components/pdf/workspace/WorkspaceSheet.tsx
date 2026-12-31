"use client";

// Mobile bottom sheet (Workspace Premium Refinement V1.0, Batch B).
// One modal pattern for the mobile workspace: the More tools and the
// contextual document panel are sections of this single sheet, never
// two competing popovers. Focus-trapped dialog with Esc/backdrop
// close, focus return to the opener, body scroll lock and safe-area
// padding. Presentational only: it owns no document state, stores
// nothing, sends nothing and adds no SSR surface (mounted client-side
// from the mobile navigation only, below lg).

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function WorkspaceSheet({
  id,
  title,
  closeLabel,
  onClose,
  returnFocusRef,
  children,
}: {
  id: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [entered, setEntered] = useState(false);
  // Latest onClose without re-running the mount effect (which would
  // steal focus back to the close button on every parent render).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;

    const previouslyFocused =
      returnFocusRef?.current ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const frame = window.requestAnimationFrame(() => setEntered(true));
    closeButtonRef.current?.focus();

    function focusableElements(): HTMLElement[] {
      if (!sheet) return [];
      return Array.from(
        sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          element.getAttribute("aria-hidden") !== "true",
      );
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = focusableElements();
      if (focusable.length === 0) {
        event.preventDefault();
        sheet?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !sheet?.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !sheet?.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      // Return focus to the opener only when it is still in the
      // document (a sheet navigation may have replaced the page).
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
    // Mount-only: the sheet is rendered only while open, so mount is
    // open and unmount is close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const titleId = `${id}-title`;

  return (
    <div
      data-workspace-sheet-backdrop
      className="fixed inset-0 z-[60] lg:hidden"
    >
      <div
        aria-hidden="true"
        data-workspace-sheet-dismiss
        onClick={onClose}
        className="absolute inset-0 bg-[rgb(0_0_0/0.55)] backdrop-blur-[2px]"
      />
      <div
        ref={sheetRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-workspace-sheet
        tabIndex={-1}
        className={
          "absolute inset-x-0 bottom-0 mx-auto flex max-h-[min(88dvh,44rem)] w-full max-w-[36rem] flex-col overflow-y-auto overscroll-contain rounded-t-[var(--radius-xl)] border border-b-0 border-[var(--border-default)] bg-[var(--surface-overlay)] px-4 pt-2 shadow-[var(--v2-elevation-4)] backdrop-blur-xl transition-transform duration-200 ease-out motion-reduce:transition-none " +
          (entered ? "translate-y-0" : "translate-y-4")
        }
        style={{
          paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
        }}
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-[var(--border-default)]"
        />
        <div className="flex items-center justify-between gap-3">
          <h2
            id={titleId}
            className="text-base font-extrabold text-[var(--text-primary)]"
          >
            {title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="lumeo-focus-ring -mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] text-lg font-extrabold text-[var(--text-secondary)] transition hover:bg-[var(--surface-selected)] hover:text-[var(--text-primary)]"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
