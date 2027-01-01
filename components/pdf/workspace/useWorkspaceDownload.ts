"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAnalytics } from "@/components/analytics/AnalyticsProvider";
import { sanitizeFileStem } from "@/lib/pdf/sanitizeFileName";
import { validateFinishPdf } from "@/lib/pdf/workspace/finishValidation";
import {
  beginWorkspaceExport,
  completeWorkspaceExport,
  failWorkspaceExport,
} from "@/lib/pdf/workspace/session";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";

/**
 * Single download sequence for the current materialized revision, shared
 * by the unified header Download action and Finish "Download PDF" so
 * filename sanitizing, the export session lifecycle, analytics events
 * and error copy can never drift between the two entry points.
 *
 * Batch D1: the exact download bytes are re-parsed and verified
 * against the revision (magic, byte length, page count) BEFORE the
 * object URL, the click, any analytics or any success claim. A failed
 * verification starts no download and stamps no success. If the
 * document or revision changes while verification is in flight, the
 * attempt aborts silently — no click, no analytics, no outcome on the
 * new revision.
 */
export function workspaceDownloadFileName(value: string): string {
  return `${sanitizeFileStem(value.replace(/\.pdf$/i, ""), "lumeo-finished")}.pdf`;
}

export function useWorkspaceDownload() {
  const { track: trackAnalytics } = useAnalytics();
  const {
    document,
    fileForCurrentRevision,
    replaceSession,
    requestWorkspaceAction,
  } = useWorkspaceDocument();
  // The outcome is keyed by revision number and derived during render,
  // so a new revision (or a cleared document) invalidates the previous
  // download message without a setState-in-effect reset.
  const revisionNumber = document?.revision.number;
  const [outcome, setOutcome] = useState<{
    revision: number | undefined;
    error: string;
    downloaded: boolean;
  }>({ revision: undefined, error: "", downloaded: false });
  const error = outcome.revision === revisionNumber ? outcome.error : "";
  const downloaded =
    outcome.revision === revisionNumber ? outcome.downloaded : false;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // Latest document identity for the stale guard: an in-flight
  // verification must notice undo/redo, a new revision or a cleared
  // document before it is allowed to click.
  const latestRef = useRef<{ id: string; revision: number } | null>(null);
  useEffect(() => {
    latestRef.current = document
      ? { id: document.id, revision: document.revision.number }
      : null;
  }, [document]);

  const performDownload = useCallback(
    async (requestedName?: string): Promise<boolean> => {
      if (!document || busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      const capturedId = document.id;
      const capturedRevision = document.revision.number;
      const isStale = () =>
        latestRef.current?.id !== capturedId ||
        latestRef.current?.revision !== capturedRevision;
      setOutcome((previous) => ({
        revision: revisionNumber,
        error: "",
        downloaded:
          previous.revision === revisionNumber ? previous.downloaded : false,
      }));
      const safeName = workspaceDownloadFileName(
        requestedName ?? document.revision.fileName,
      );
      // The export lifecycle stamps activeArea "export" (Finish owns
      // it there). A header download from Edit/Pages/Sign/Add must
      // restore the area the user is actually in, on success and on
      // failure, or navigation/undo routing would claim Finish.
      const previousArea = document.session.state.activeArea;
      let exporting = document.session;

      const restoreArea = <
        T extends { state: { activeArea: typeof previousArea } },
      >(
        session: T,
      ): T =>
        previousArea === "export"
          ? session
          : {
              ...session,
              state: { ...session.state, activeArea: previousArea },
            };

      try {
        const file = fileForCurrentRevision();
        if (!file) throw new Error("The current PDF is unavailable.");

        exporting = beginWorkspaceExport(document.session);
        replaceSession(exporting);

        // Verify the exact bytes about to be downloaded. Validation
        // re-parses a copy, so the File stays intact whatever pdf.js
        // does to the buffer it is handed.
        const validation = await validateFinishPdf(
          await file.arrayBuffer(),
          {
            byteLength: document.revision.byteLength,
            pageCount: document.revision.pageCount,
          },
        );
        if (isStale()) {
          // The workspace moved on while verifying. Abort silently:
          // no click, no analytics, and no session/outcome stamp on
          // the new revision (replaceSession would apply the old
          // export session to whatever revision is current now).
          return false;
        }
        if (!validation.ok) {
          replaceSession(restoreArea(failWorkspaceExport(exporting)));
          setOutcome({
            revision: revisionNumber,
            error:
              "Could not verify this PDF, so the download was not started. Your PDF is still open in this workspace.",
            downloaded: false,
          });
          return false;
        }

        const url = URL.createObjectURL(file);
        const link = window.document.createElement("a");
        link.href = url;
        link.download = safeName;
        window.document.body.appendChild(link);
        trackAnalytics({ eventName: "workspace_download_started" });
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);

        replaceSession(restoreArea(completeWorkspaceExport(exporting)));
        setOutcome({ revision: revisionNumber, error: "", downloaded: true });
        trackAnalytics({ eventName: "workspace_completed" });
        return true;
      } catch {
        if (isStale()) return false;
        try {
          replaceSession(restoreArea(failWorkspaceExport(exporting)));
        } catch {
          // The export may have failed before an exporting state existed.
        }
        setOutcome((previous) => ({
          revision: revisionNumber,
          error:
            "Could not prepare the download. Your PDF is still open in this workspace.",
          downloaded:
            previous.revision === revisionNumber ? previous.downloaded : false,
        }));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [document, fileForCurrentRevision, replaceSession, revisionNumber, trackAnalytics],
  );

  // Compatibility honesty (whiteout/sign/crop) is assessed here, the
  // single funnel for header + Finish downloads, once per document.
  // A confirm returns false now and performs the same download on
  // proceed; acknowledgement makes the next download direct.
  // Batch D1: validation lives inside performDownload, so it runs
  // only after this honesty dialog allows/proceeds, and still before
  // the click, any analytics or any success claim. Busy/verifying
  // state is set by performDownload once it actually starts.
  const download = useCallback(
    async (requestedName?: string): Promise<boolean> => {
      if (!document || busyRef.current) return false;
      let performed: Promise<boolean> | null = null;
      const decision = requestWorkspaceAction({ kind: "download" }, () => {
        performed = performDownload(requestedName);
      });
      return decision.kind === "allow" && performed ? performed : false;
    },
    [document, performDownload, requestWorkspaceAction],
  );

  const resetDownloaded = useCallback(
    () => setOutcome((previous) => ({ ...previous, downloaded: false })),
    [],
  );

  return { download, error, downloaded, resetDownloaded, busy };
}
