"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AuraButton, AuraInput, AuraStatus } from "@/components/ui/Aura";
import { measuredFinishReduction } from "@/lib/pdf/workspace/finishValidation";
import { visibleWorkspaceHistory } from "@/lib/pdf/workspace/presentation";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";
import {
  useWorkspaceDownload,
  workspaceDownloadFileName,
} from "./useWorkspaceDownload";
import { WorkspaceFinishPreview } from "./WorkspaceFinishPreview";
import { WorkspaceJourney } from "./WorkspaceJourney";
import { WorkspaceSecondaryExports } from "./WorkspaceSecondaryExports";
import { WorkspaceFlowCreator } from "./WorkspaceFlowCreator";

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function changeSummaries(
  operations: ReturnType<typeof visibleWorkspaceHistory>,
): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const operation of operations) {
    counts.set(operation.description, (counts.get(operation.description) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, count]) => ({ label, count }));
}

export function WorkspaceFinish() {
  const router = useRouter();
  const { document, continueCurrent, clearDocument, requestWorkspaceAction } =
    useWorkspaceDocument();
  const { download, error, downloaded, resetDownloaded, busy } =
    useWorkspaceDownload();
  const [name, setName] = useState(() =>
    workspaceDownloadFileName(
      document?.revision.fileName ?? "lumeo-finished.pdf",
    ),
  );

  const changes = useMemo(() => {
    if (!document) return [];
    return changeSummaries(
      visibleWorkspaceHistory(
        document.session.history.operations,
        document.session.state.historyCursor,
        12,
      ),
    );
  }, [document]);

  // Measured only: shown solely while the applied Compress output is
  // still exactly this revision (see measuredFinishReduction). Origin
  // size is never presented as savings.
  const reduction = useMemo(() => {
    if (!document) return null;
    return measuredFinishReduction(
      document.session.history.operations,
      document.session.state.historyCursor,
      document.revision.byteLength,
    );
  }, [document]);

  if (!document) {
    return (
      <section className="mx-auto max-w-[720px] rounded-[var(--radius-2xl)] border border-[var(--border-default)] bg-[var(--surface-raised)] p-6 text-center shadow-[var(--v2-elevation-2)]">
        <h2 className="font-serif text-2xl font-semibold text-[var(--text-primary)]">
          No PDF is open
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--text-secondary)]">
          Finish appears after you continue a PDF between Lumeo tools.
        </p>
        <AuraButton
          type="button"
          variant="secondary"
          size="md"
          onClick={() => router.push("/pdf")}
          className="mt-5"
        >
          Start PDF Workspace
        </AuraButton>
        <AuraButton
          type="button"
          variant="secondary"
          size="md"
          onClick={() => router.push("/pdf-tools")}
          className="mt-2"
        >
          Browse standalone tools
        </AuraButton>
      </section>
    );
  }

  const currentDocument = document;
  const safeName = workspaceDownloadFileName(name);
  const pageLabel = `${currentDocument.revision.pageCount} ${currentDocument.revision.pageCount === 1 ? "page" : "pages"}`;

  function moveToCompress() {
    requestWorkspaceAction(
      { kind: "navigate", fromArea: "export", toArea: "optimize" },
      () => {
        if (!continueCurrent("optimize")) return;
        router.push("/pdf/compress");
      },
    );
  }

  function startAnotherPdf() {
    // Undownloaded committed work must never be cleared silently.
    requestWorkspaceAction({ kind: "clear-document" }, () => {
      clearDocument();
      router.push("/pdf");
    });
  }

  function downloadPdf() {
    void download(name);
  }

  return (
    <section className="mx-auto grid max-w-[940px] gap-4">
      <div className="rounded-[var(--radius-2xl)] border border-[var(--border-default)] bg-[var(--surface-raised)] p-5 shadow-[var(--v2-elevation-2)] sm:p-6">
        <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="aura-text-label text-[var(--text-accent)]">READY TO FINISH</p>
            <h2 className="mt-2 font-serif text-2xl font-semibold text-[var(--text-primary)]">
              Review your PDF
            </h2>
            <p className="mt-2 max-w-xl truncate text-sm font-bold text-[var(--text-primary)]">
              {currentDocument.revision.fileName}
            </p>
            <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">
              {pageLabel} · {formatBytes(currentDocument.revision.byteLength)}
            </p>
          </div>
          <AuraStatus
            tone="neutral"
            label={`Revision ${currentDocument.revision.number}`}
          />
        </div>

        <WorkspaceJourney stage="finish" />

        <div className="grid gap-5 pt-5 md:grid-cols-[220px_minmax(0,1fr)]">
          <WorkspaceFinishPreview />
          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.75fr)]">
          <div>
            <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
              Changes in this PDF
            </h3>
            {changes.length > 0 ? (
              <ul className="mt-3 grid gap-2">
                {changes.map((item) => (
                  <li
                    key={item.label}
                    className="flex min-h-10 items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.025)] px-3 py-2 text-sm"
                  >
                    <span className="text-[var(--text-secondary)]">{item.label}</span>
                    {item.count > 1 ? (
                      <span className="shrink-0 text-xs font-bold text-[var(--text-muted)]">
                        ×{item.count}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">
                The current PDF is ready to download.
              </p>
            )}
          </div>

          <div className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[rgba(var(--paper-rgb),0.025)] p-4">
            <label className="block text-xs font-extrabold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
              File name
              <AuraInput
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  resetDownloaded();
                }}
                onBlur={() => setName(safeName)}
                className="mt-2 font-bold normal-case tracking-normal"
                inputMode="text"
              />
            </label>

            <AuraButton
              type="button"
              variant="secondary"
              size="md"
              onClick={moveToCompress}
              className="mt-4 w-full"
            >
              Reduce size first
            </AuraButton>
            <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
              Optional. This opens the existing Compress tool with the same PDF.
            </p>
            {reduction ? (
              <p
                data-workspace-finish-reduction
                className="mt-3 text-xs font-semibold leading-5 text-[var(--atelier-sage-300)]"
              >
                Compressed from {formatBytes(reduction.originalBytes)} to{" "}
                {formatBytes(reduction.outputBytes)} (−{reduction.percent}%)
              </p>
            ) : null}
          </div>
          </div>
        </div>
      </div>

      <WorkspaceSecondaryExports name={name} />

      <WorkspaceFlowCreator
        key={`${currentDocument.id}:${currentDocument.revision.number}:${currentDocument.session.history.cursor}`}
        session={currentDocument.session}
      />

      <div
        className="sticky z-20 rounded-[var(--radius-2xl)] border border-[var(--border-default)] bg-[var(--surface-overlay)] p-3 shadow-[var(--v2-elevation-4)] backdrop-blur-xl"
        style={{
          bottom:
            "calc(0.75rem + env(safe-area-inset-bottom) + var(--workspace-mobile-nav-offset, 0px))",
        }}
      >
        <AuraButton
          type="button"
          variant="primary"
          size="lg"
          onClick={downloadPdf}
          disabled={busy}
          aria-busy={busy || undefined}
          loading={busy}
          className="w-full"
        >
          {busy ? "Verifying…" : "Download PDF"}
        </AuraButton>
        {downloaded ? (
          <div className="mt-2 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
            <p className="text-center text-xs font-semibold text-[var(--atelier-sage-300)]">
              Verified — download prepared. Your workspace stays open.
            </p>
            <button
              type="button"
              onClick={startAnotherPdf}
              className="lumeo-focus-ring min-h-9 rounded-[var(--radius-md)] px-3 text-xs font-bold text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
            >
              Start another PDF
            </button>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-center text-xs font-semibold text-[var(--text-danger)]">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
