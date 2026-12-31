"use client";

import { useEffect, useRef } from "react";
import type {
  WorkspaceArea,
  WorkspaceDocument,
} from "@/lib/pdf/workspace/model";
import type { WorkspaceDraftState } from "@/lib/pdf/workspace/compatibility";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";

/**
 * Registers the open document and reports this area's draft state.
 * `draftState` is required (Batch C2): every workspace binding must say
 * explicitly whether its area-local work is clean, dirty, or unknown —
 * a silent default is how dirty drafts used to be lost on navigation.
 * Reports are keyed by area + document id; cleanup clears only this
 * binding's own report, never another area's.
 */
export function WorkspaceDocumentBinding({
  area,
  fileName,
  bytes,
  pageCount,
  document,
  draftState,
}: {
  area: WorkspaceArea;
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  document: WorkspaceDocument;
  draftState: WorkspaceDraftState;
}) {
  const { adoptDocument, reportDraftState, clearDraftReport } =
    useWorkspaceDocument();

  useEffect(() => {
    adoptDocument({
      area,
      fileName,
      bytes,
      pageCount,
      document,
    });
  }, [adoptDocument, area, bytes, document, fileName, pageCount]);

  useEffect(() => {
    reportDraftState({ area, documentId: document.id, state: draftState });
  }, [area, document.id, draftState, reportDraftState]);

  // Unmount-only cleanup of this binding's own keyed report. A separate
  // effect (not the report effect's cleanup) so a state change never
  // transiently clears the report before re-reporting.
  const identityRef = useRef({ area, documentId: document.id });
  useEffect(() => {
    identityRef.current = { area, documentId: document.id };
  }, [area, document.id]);
  useEffect(() => {
    return () => {
      clearDraftReport(identityRef.current.area, identityRef.current.documentId);
    };
  }, [clearDraftReport]);

  return null;
}
