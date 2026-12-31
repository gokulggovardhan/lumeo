"use client";

import { useCallback, useEffect, useState } from "react";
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
  const { document, fileForCurrentRevision, replaceSession } =
    useWorkspaceDocument();
  const [error, setError] = useState("");
  const [downloaded, setDownloaded] = useState(false);

  // A new revision (or a cleared document) invalidates the previous
  // download outcome message.
  const revisionNumber = document?.revision.number;
  useEffect(() => {
    setError("");
    setDownloaded(false);
  }, [revisionNumber]);

  const download = useCallback(
    (requestedName?: string): boolean => {
      if (!document) return false;
      setError("");
      const safeName = workspaceDownloadFileName(
        requestedName ?? document.revision.fileName,
      );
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

        replaceSession(completeWorkspaceExport(exporting));
        setDownloaded(true);
        trackAnalytics({ eventName: "workspace_completed" });
        return true;
      } catch {
        try {
          replaceSession(failWorkspaceExport(exporting));
        } catch {
          // The export may have failed before an exporting state existed.
        }
        setError(
          "Could not prepare the download. Your PDF is still open in this workspace.",
        );
        return false;
      }
    },
    [document, fileForCurrentRevision, replaceSession, trackAnalytics],
  );

  const resetDownloaded = useCallback(() => setDownloaded(false), []);

  return { download, error, downloaded, resetDownloaded };
}
