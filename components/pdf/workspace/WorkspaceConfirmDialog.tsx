"use client";

import { useEffect, useId, useRef } from "react";
import {
  WORKSPACE_COMPATIBILITY_COPY,
  type WorkspaceCompatibilityReason,
} from "@/lib/pdf/workspace/compatibility";

export type WorkspacePendingGuardView = {
  reasons: readonly WorkspaceCompatibilityReason[];
  options: readonly ("stay" | "discard-draft" | "apply-draft" | "proceed")[];
};

/**
 * One shared confirmation dialog for every workspace guard decision
 * (Batch C2). Safe choice first: Stay is default-focused, Escape and
 * backdrop both mean Stay, and the destructive/proceed option is never
 * the default. Focus is trapped while open and returned to the invoker
 * on close. Copy is single-sourced from the compatibility model so the
 * honesty wording (whiteout/crop/sign/compress) can never drift.
 */
export function WorkspaceConfirmDialog({
  pending,
  onStay,
  onProceed,
}: {
  pending: WorkspacePendingGuardView | null;
  onStay: () => void;
  onProceed: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const stayRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pending) return;
    const invoker =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    stayRef.current?.focus();
    return () => {
      if (invoker?.isConnected) invoker.focus();
    };
  }, [pending]);

  if (!pending || pending.reasons.length === 0) return null;

  const firstCopy = WORKSPACE_COMPATIBILITY_COPY[pending.reasons[0]];
  const proceedOptions = pending.options.filter((option) => option !== "stay");

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onStay();
      return;
    }
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      data-workspace-confirm-dialog
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center"
      style={{
        paddingTop: "max(1rem, env(safe-area-inset-top))",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
        paddingLeft: "max(1rem, env(safe-area-inset-left))",
        paddingRight: "max(1rem, env(safe-area-inset-right))",
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onStay();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="w-full max-w-md rounded-[var(--radius-2xl)] border border-[var(--border-default)] bg-[var(--surface-overlay)] p-5 shadow-[var(--v2-elevation-4)]"
      >
        <h2
          id={titleId}
          className="font-serif text-xl font-semibold text-[var(--text-primary)]"
        >
          {firstCopy.title}
        </h2>
        <div id={bodyId} className="mt-2 grid gap-3">
          {pending.reasons.map((reason, index) => {
            const copy = WORKSPACE_COMPATIBILITY_COPY[reason];
            return (
              <div key={reason}>
                {index > 0 ? (
                  <p className="text-sm font-extrabold text-[var(--text-primary)]">
                    {copy.title}
                  </p>
                ) : null}
                <p className="text-sm leading-6 text-[var(--text-secondary)]">
                  {copy.body}
                </p>
              </div>
            );
          })}
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={stayRef}
            type="button"
            onClick={onStay}
            className="lumeo-focus-ring min-h-11 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--surface-raised)] px-5 text-sm font-extrabold text-[var(--text-primary)] transition hover:bg-[var(--surface-selected)]"
          >
            Stay
          </button>
          {proceedOptions.map((option) => (
            <button
              key={option}
              type="button"
              onClick={onProceed}
              className="lumeo-primary-action lumeo-focus-ring inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-[var(--emerald-600)] px-5 text-sm font-bold text-[var(--text-on-accent)] shadow-[var(--shadow-success)] transition hover:bg-[var(--emerald-500)]"
            >
              {option === "apply-draft"
                ? "Apply and continue"
                : firstCopy.proceedLabel}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
