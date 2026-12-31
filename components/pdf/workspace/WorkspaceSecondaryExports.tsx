"use client";

// Workspace Finish secondary (side) exports — Batch D2.
// Text / JPG / Word downloads from the current revision, below the
// Finish changes and above the sticky Download PDF bar. Side-exports
// never create a revision, touch history, record a recent file, or
// send analytics; failure/cancel leaves Finish exactly as before.
// All engines load lazily on click via lib/pdf/workspace/
// secondaryExports.ts, so this section adds no engine weight to the
// Finish route's initial JS.

import { useEffect, useReducer, useRef } from "react";
import { AuraButton } from "@/components/ui/Aura";
import { workspaceRuntimeBytes } from "@/lib/pdf/workspace/runtime";
import {
  exportSecondaryImages,
  exportSecondaryText,
  exportSecondaryWord,
  INITIAL_SECONDARY_EXPORT_STATE,
  secondaryExportReducer,
  secondaryExportStem,
  secondaryImagesWarning,
  type SecondaryExportKind,
  type SecondaryExportOutcome,
  type SecondaryExportSnapshot,
} from "@/lib/pdf/workspace/secondaryExports";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";

const EXPORT_OPTIONS: Array<{
  kind: SecondaryExportKind;
  title: string;
  busyLabel: string;
}> = [
  { kind: "text", title: "Plain text", busyLabel: "Extracting…" },
  { kind: "images", title: "JPG images", busyLabel: "Rendering…" },
  { kind: "word", title: "Word document", busyLabel: "Converting…" },
];

export function WorkspaceSecondaryExports({ name }: { name: string }) {
  const { document } = useWorkspaceDocument();
  const [state, dispatch] = useReducer(
    secondaryExportReducer,
    INITIAL_SECONDARY_EXPORT_STATE,
  );
  const abortRef = useRef<AbortController | null>(null);
  const documentRef = useRef(document);
  useEffect(() => {
    documentRef.current = document;
  }, [document]);

  // Leaving Finish mid-export cancels the side-export; the document
  // itself is untouched either way.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!document) return null;

  const pageCount = document.revision.pageCount;
  const byteLength = document.revision.byteLength;
  const busy = state.phase !== "idle";
  const currentSnapshot: SecondaryExportSnapshot = {
    documentId: document.id,
    revisionNumber: document.revision.number,
  };
  // An outcome from an older revision/document is not shown against
  // the current one (same keying rule as the primary download).
  const outcomeVisible =
    state.outcome !== null &&
    state.snapshot !== null &&
    state.snapshot.documentId === currentSnapshot.documentId &&
    state.snapshot.revisionNumber === currentSnapshot.revisionNumber;

  function buttonLabelFor(kind: SecondaryExportKind): string {
    if (kind === "text") return "Download .txt";
    if (kind === "word") return "Download .docx";
    return pageCount === 1 ? "Download JPG" : "Download ZIP";
  }

  function descriptionFor(kind: SecondaryExportKind): string {
    if (kind === "text") return "All pages, plain text.";
    if (kind === "word") return "Editable Word document.";
    return pageCount === 1
      ? "Page 1 · 150 DPI JPG."
      : `All ${pageCount} pages · 150 DPI · ZIP.`;
  }

  async function runExport(kind: SecondaryExportKind) {
    const current = documentRef.current;
    if (!current || abortRef.current) return;
    const snapshot: SecondaryExportSnapshot = {
      documentId: current.id,
      revisionNumber: current.revision.number,
    };
    const stem = secondaryExportStem(name);
    // Caller-owned copy: engines may detach the buffer they parse,
    // and the revision bytes must never be mutated by a side-export.
    const bytes = workspaceRuntimeBytes(current);
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({
      type: "start",
      kind,
      snapshot,
      progress:
        kind === "text"
          ? "Extracting text…"
          : kind === "images"
            ? "Rendering pages…"
            : "Preparing Word conversion…",
    });

    const base = {
      bytes,
      stem,
      snapshot,
      signal: controller.signal,
      getCurrentSnapshot: (): SecondaryExportSnapshot | null => {
        const live = documentRef.current;
        return live
          ? {
              documentId: live.id,
              revisionNumber: live.revision.number,
            }
          : null;
      },
    };

    let outcome: SecondaryExportOutcome;
    try {
      if (kind === "text") {
        outcome = await exportSecondaryText({
          ...base,
          onProgress: (page, total) =>
            dispatch({
              type: "progress",
              progress: `Extracting text — page ${page} of ${total}.`,
            }),
        });
      } else if (kind === "images") {
        outcome = await exportSecondaryImages({
          ...base,
          pageCount: current.revision.pageCount,
          onProgress: (page, total) =>
            dispatch({
              type: "progress",
              progress: `Rendering page ${page} of ${total}.`,
            }),
        });
      } else {
        outcome = await exportSecondaryWord({
          ...base,
          onProgress: (message) =>
            dispatch({ type: "progress", progress: message }),
        });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
    dispatch({ type: "finish", outcome });
  }

  function requestExport(kind: SecondaryExportKind) {
    if (busy || abortRef.current) return;
    if (kind === "images") {
      const warning = secondaryImagesWarning({
        pageCount,
        byteLength,
      });
      if (warning) {
        dispatch({
          type: "warn",
          kind,
          snapshot: currentSnapshot,
          warning,
        });
        return;
      }
    }
    void runExport(kind);
  }

  function continueImagesExport() {
    // The warning was sized for a specific revision; if the PDF
    // changed while it was shown, start over instead of exporting a
    // different document than the one that was warned about.
    if (
      !state.snapshot ||
      state.snapshot.documentId !== currentSnapshot.documentId ||
      state.snapshot.revisionNumber !== currentSnapshot.revisionNumber
    ) {
      dispatch({ type: "reset" });
      return;
    }
    void runExport("images");
  }

  function cancelExport() {
    if (state.phase === "warning") {
      dispatch({ type: "reset" });
      return;
    }
    abortRef.current?.abort();
  }

  return (
    <section
      data-workspace-secondary-exports
      aria-label="Export another format"
      className="rounded-[var(--radius-2xl)] border border-[var(--border-default)] bg-[var(--surface-raised)] p-5 shadow-[var(--v2-elevation-2)] sm:p-6"
    >
      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
        Export another format
      </h3>
      <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">
        Side exports from the current PDF. Your workspace, revision and
        history stay unchanged.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {EXPORT_OPTIONS.map((option) => {
          const active = busy && state.kind === option.kind;
          return (
            <div
              key={option.kind}
              className="flex flex-col rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.025)] p-4"
            >
              <p className="text-sm font-extrabold text-[var(--text-primary)]">
                {option.title}
              </p>
              <p className="mt-1 flex-1 text-xs leading-5 text-[var(--text-secondary)]">
                {descriptionFor(option.kind)}
              </p>
              <AuraButton
                type="button"
                variant="secondary"
                size="md"
                disabled={busy}
                aria-busy={active || undefined}
                data-secondary-export={option.kind}
                onClick={() => requestExport(option.kind)}
                className="mt-3 w-full"
              >
                {active && state.phase === "running"
                  ? option.busyLabel
                  : buttonLabelFor(option.kind)}
              </AuraButton>
            </div>
          );
        })}
      </div>

      {state.phase === "warning" ? (
        <div
          role="alert"
          className="mt-4 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[rgba(var(--paper-rgb),0.04)] p-4"
        >
          <p className="text-sm leading-6 text-[var(--text-primary)]">
            {state.progress}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <AuraButton
              type="button"
              variant="secondary"
              size="md"
              onClick={continueImagesExport}
            >
              Continue JPG export
            </AuraButton>
            <AuraButton
              type="button"
              variant="secondary"
              size="md"
              onClick={cancelExport}
            >
              Cancel
            </AuraButton>
          </div>
        </div>
      ) : null}

      {state.phase === "running" ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p
            role="status"
            aria-live="polite"
            className="text-sm font-semibold text-[var(--text-secondary)]"
          >
            {state.progress}
          </p>
          <AuraButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={cancelExport}
          >
            Cancel export
          </AuraButton>
        </div>
      ) : null}

      {outcomeVisible && state.outcome ? (
        state.outcome.status === "failed" ? (
          <p
            role="alert"
            className="mt-4 text-sm font-semibold text-[var(--text-danger)]"
          >
            {state.outcome.detail}
          </p>
        ) : (
          <p
            role="status"
            className="mt-4 text-sm font-semibold text-[var(--text-secondary)]"
          >
            {state.outcome.detail}
          </p>
        )
      ) : null}
    </section>
  );
}
