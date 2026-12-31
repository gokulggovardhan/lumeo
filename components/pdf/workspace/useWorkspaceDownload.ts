"use client";

import { useCallback, useState } from "react";
import { useAnalytics } from "@/components/analytics/AnalyticsProvider";
import { sanitizeFileStem } from "@/lib/pdf/sanitizeFileName";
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

  const performDownload = useCallback(
    (requestedName?: string): boolean => {
      if (!document) return false;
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

      try {
        const file = fileForCurrentRevision();
        if (!file) throw new Error("The current PDF is unavailable.");

        exporting = beginWorkspaceExport(document.session);
        replaceSession(exporting);

        const url = URL.createObjectURL(file);
        const link = window.document.createElement("a");
        link.href = url;
        link.download = safeName;
        window.document.body.appendChild(link);
        trackAnalytics({ eventName: "workspace_download_started" });
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);

        const completed = completeWorkspaceExport(exporting);
        replaceSession(
          previousArea === "export"
            ? completed
            : {
                ...completed,
                state: { ...completed.state, activeArea: previousArea },
              },
        );
        setOutcome({ revision: revisionNumber, error: "", downloaded: true });
        trackAnalytics({ eventName: "workspace_completed" });
        return true;
      } catch {
        try {
          const failed = failWorkspaceExport(exporting);
          replaceSession(
            previousArea === "export"
              ? failed
              : {
                  ...failed,
                  state: { ...failed.state, activeArea: previousArea },
                },
          );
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
      }
    },
    [document, fileForCurrentRevision, replaceSession, revisionNumber, trackAnalytics],
  );

  // Compatibility honesty (whiteout/sign/crop) is assessed here, the
  // single funnel for header + Finish downloads, once per document.
  // A confirm returns false now and performs the same download on
  // proceed; acknowledgement makes the next download direct.
  const download = useCallback(
    (requestedName?: string): boolean => {
      if (!document) return false;
      let performed = false;
      const decision = requestWorkspaceAction({ kind: "download" }, () => {
        performed = performDownload(requestedName);
      });
      return decision.kind === "allow" ? performed : false;
    },
    [document, performDownload, requestWorkspaceAction],
  );

  const resetDownloaded = useCallback(
    () => setOutcome((previous) => ({ ...previous, downloaded: false })),
    [],
  );

  return { download, error, downloaded, resetDownloaded };
}
