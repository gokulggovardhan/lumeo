"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { WorkspaceArea, WorkspaceDocument } from "@/lib/pdf/workspace/model";
import { useAnalytics } from "@/components/analytics/AnalyticsProvider";
import {
  appendWorkspaceCheckpoint,
  canRedoWorkspaceCheckpoint,
  canUndoWorkspaceCheckpoint,
  createWorkspaceRevisionHistory,
  currentWorkspaceCheckpoint,
  redoWorkspaceCheckpoint,
  replaceCurrentWorkspaceCheckpoint,
  undoWorkspaceCheckpoint,
  type WorkspaceRevisionHistory,
} from "@/lib/pdf/workspace/revisionHistory";
import {
  createDocumentSession,
  setWorkspaceArea,
  type DocumentSession,
} from "@/lib/pdf/workspace/session";
import {
  createWorkspaceViewContext,
  reconcileWorkspaceViewContext,
  updateWorkspaceViewContext,
  type WorkspaceViewContext,
} from "@/lib/pdf/workspace/viewContext";
import {
  createWorkspaceRuntime,
  createWorkspaceRuntimeFromSession,
  mergeWorkspaceSessions,
  publishWorkspaceRevision,
  updateWorkspaceRuntimeSession,
  workspaceRuntimeBytes,
  type PublishWorkspaceRevisionInput,
  type WorkspaceDocumentRuntime,
} from "@/lib/pdf/workspace/runtime";

type StartWorkspaceDocumentInput = {
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  initialArea: WorkspaceArea;
};

type PublishSharedRevisionInput = Omit<
  PublishWorkspaceRevisionInput,
  "expectedRevision"
> & {
  expectedRevision?: number;
};

type AdoptWorkspaceDocumentInput = {
  area: WorkspaceArea;
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  document: WorkspaceDocument;
};

type SyncWorkspaceRevisionInput = {
  area: WorkspaceArea;
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  session: DocumentSession;
};

type StageWorkspaceContinuationInput = {
  target: WorkspaceArea;
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  session: DocumentSession;
};

export type WorkspaceContinuationPayload = {
  file: File;
  runtime: WorkspaceDocumentRuntime;
};

export type WorkspaceDocumentHealthFacts = {
  hasSearchableText?: boolean | null;
  scannedPageCount?: number | null;
  rotatedPageCount?: number | null;
  imageHeavy?: boolean | null;
};

export type WorkspaceGlobalHistoryState = {
  connected: boolean;
  canUndo: boolean;
  canRedo: boolean;
  checkpointCount: number;
  cursor: number;
};

const EMPTY_GLOBAL_HISTORY: WorkspaceGlobalHistoryState = {
  connected: false,
  canUndo: false,
  canRedo: false,
  checkpointCount: 0,
  cursor: 0,
};

export type WorkspaceDraftHistory = {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
};

type WorkspaceDocumentContextValue = {
  document: WorkspaceDocumentRuntime | null;
  continuationTarget: WorkspaceArea | null;
  globalHistory: WorkspaceGlobalHistoryState;
  draftHistory: WorkspaceDraftHistory | null;
  registerDraftHistory: (history: WorkspaceDraftHistory | null) => void;
  documentHealth: WorkspaceDocumentHealthFacts;
  draftUnsavedChanges: boolean;
  reportDraftUnsavedChanges: (dirty: boolean) => void;
  reportDocumentHealth: (
    facts: WorkspaceDocumentHealthFacts,
    documentId?: string,
  ) => void;
  undoWorkspace: () => WorkspaceDocumentRuntime | null;
  redoWorkspace: () => WorkspaceDocumentRuntime | null;
  startDocument: (
    input: StartWorkspaceDocumentInput,
  ) => WorkspaceDocumentRuntime;
  adoptDocument: (
    input: AdoptWorkspaceDocumentInput,
  ) => WorkspaceDocumentRuntime;
  syncRevision: (
    input: SyncWorkspaceRevisionInput,
  ) => WorkspaceDocumentRuntime;
  publishRevision: (
    input: PublishSharedRevisionInput,
  ) => WorkspaceDocumentRuntime | null;
  replaceSession: (session: DocumentSession) => WorkspaceDocumentRuntime | null;
  stageContinuation: (
    input: StageWorkspaceContinuationInput,
  ) => WorkspaceDocumentRuntime;
  takeContinuation: (
    target: WorkspaceArea,
  ) => WorkspaceContinuationPayload | null;
  continueCurrent: (target: WorkspaceArea) => WorkspaceDocumentRuntime | null;
  fileForCurrentRevision: () => File | null;
  clearDocument: () => void;
};

function equalArrayBuffers(left: ArrayBuffer, right: ArrayBuffer): boolean {
  if (left.byteLength !== right.byteLength) return false;
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function matchesMaterializedRevision(
  runtime: WorkspaceDocumentRuntime,
  input: Pick<StageWorkspaceContinuationInput, "fileName" | "bytes" | "pageCount">,
): boolean {
  return (
    runtime.revision.fileName === input.fileName &&
    runtime.revision.pageCount === input.pageCount &&
    equalArrayBuffers(runtime.revision.bytes, input.bytes)
  );
}

function assertContinuationTransfer(
  previous: WorkspaceDocumentRuntime | null,
  input: StageWorkspaceContinuationInput,
  next: WorkspaceDocumentRuntime,
): void {
  const continuesCurrentDocument =
    previous?.session.state.document.id === input.session.state.document.id;
  const expectedRevision = continuesCurrentDocument
    ? previous.revision.number + (matchesMaterializedRevision(previous, input) ? 0 : 1)
    : 0;

  if (next.revision.number !== expectedRevision) {
    throw new Error("Workspace continuation revision did not advance safely.");
  }
  if (next.revision.fileName !== input.fileName) {
    throw new Error("Workspace continuation filename changed unexpectedly.");
  }
  if (next.revision.pageCount !== input.pageCount) {
    throw new Error("Workspace continuation page count changed unexpectedly.");
  }
  if (next.revision.byteLength !== input.bytes.byteLength) {
    throw new Error("Workspace continuation bytes changed unexpectedly.");
  }
  if (next.session.state.document.id !== input.session.state.document.id) {
    throw new Error("Workspace continuation changed document identity.");
  }
  if (next.session.state.activeArea !== input.target) {
    throw new Error("Workspace continuation opened the wrong tool area.");
  }
}

const WorkspaceDocumentContext =
  createContext<WorkspaceDocumentContextValue | null>(null);

/**
 * View context (current page / selection / zoom / fit / scroll) lives in
 * a separate context so page and zoom updates do not re-render every
 * useWorkspaceDocument consumer. In-memory only, like the document.
 */
export type WorkspaceViewContextValue = {
  viewContext: WorkspaceViewContext;
  updateViewContext: (patch: Partial<WorkspaceViewContext>) => void;
};

const WorkspaceViewContextState =
  createContext<WorkspaceViewContextValue | null>(null);

function workspacePageIdsOf(
  document: WorkspaceDocumentRuntime,
): readonly string[] {
  return document.session.state.document.pages
    .filter((page) => !page.deleted)
    .map((page) => page.id);
}

function effectiveWorkspaceViewContext(
  stored: {
    documentId: string | null;
    pageIds: readonly string[];
    context: WorkspaceViewContext;
  },
  document: WorkspaceDocumentRuntime | null,
): WorkspaceViewContext {
  if (!document) return createWorkspaceViewContext();
  const pageIds = workspacePageIdsOf(document);
  if (stored.documentId !== document.session.state.document.id) {
    return createWorkspaceViewContext(pageIds[0] ?? null);
  }
  const topologyChanged =
    stored.pageIds.length !== pageIds.length ||
    stored.pageIds.some((id, index) => id !== pageIds[index]);
  return topologyChanged
    ? reconcileWorkspaceViewContext(stored.context, stored.pageIds, pageIds)
    : stored.context;
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}:${crypto.randomUUID()}`;
  }
  return `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
}

export function WorkspaceDocumentProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [document, setDocument] =
    useState<WorkspaceDocumentRuntime | null>(null);
  const documentRef = useRef<WorkspaceDocumentRuntime | null>(null);
  const { availability: analyticsAvailability, track: trackAnalytics } = useAnalytics();
  // Document identity is used only in memory to deduplicate funnel transitions.
  // It is never included in a network request or an analytics payload.
  const funnelRef = useRef<{ documentId: string; area: WorkspaceArea } | null>(null);
  useEffect(() => {
    if (!document) {
      funnelRef.current = null;
      return;
    }
    if (analyticsAvailability !== "enabled") return;

    const documentId = document.session.state.document.id;
    const area = document.session.state.activeArea;
    const previous = funnelRef.current;
    if (!previous || previous.documentId !== documentId) {
      trackAnalytics({ eventName: "workspace_started" });
      if (area === "export") {
        trackAnalytics({ eventName: "workspace_finish_opened" });
      }
    } else if (previous.area !== area) {
      trackAnalytics({
        eventName: area === "export" ? "workspace_finish_opened" : "workspace_tool_switched",
      });
    } else {
      return;
    }
    funnelRef.current = { documentId, area };
  }, [analyticsAvailability, document, trackAnalytics]);
  const [continuationTarget, setContinuationTarget] =
    useState<WorkspaceArea | null>(null);
  const continuationTargetRef = useRef<WorkspaceArea | null>(null);
  const historyRef = useRef<WorkspaceRevisionHistory | null>(null);
  const [globalHistory, setGlobalHistory] =
    useState<WorkspaceGlobalHistoryState>(EMPTY_GLOBAL_HISTORY);
  const [documentHealth, setDocumentHealth] =
    useState<WorkspaceDocumentHealthFacts>({});
  const [draftUnsavedChanges, setDraftUnsavedChanges] = useState(false);
  const [draftHistory, setDraftHistory] =
    useState<WorkspaceDraftHistory | null>(null);
  const registerDraftHistory = useCallback(
    (history: WorkspaceDraftHistory | null) => {
      setDraftHistory((previous) =>
        history === null && previous !== null ? null : history ?? previous,
      );
    },
    [],
  );
  const reportDraftUnsavedChanges = useCallback((dirty: boolean) => {
    setDraftUnsavedChanges(dirty);
  }, []);
  // View context is stored with the document identity + page topology
  // it belongs to and derived during render: a new document resets it,
  // a topology change (reorder/delete/insert, undo/redo) reconciles it,
  // and a revision publish of the same document preserves the page.
  // No setState-in-effect, no storage, no network.
  const [viewState, setViewState] = useState<{
    documentId: string | null;
    pageIds: readonly string[];
    context: WorkspaceViewContext;
  }>(() => ({
    documentId: null,
    pageIds: [],
    context: createWorkspaceViewContext(),
  }));
  const viewContext = useMemo(
    () => effectiveWorkspaceViewContext(viewState, document),
    [document, viewState],
  );
  const updateViewContext = useCallback(
    (patch: Partial<WorkspaceViewContext>) => {
      setViewState((previous) => {
        const current = documentRef.current;
        return {
          documentId: current?.session.state.document.id ?? null,
          pageIds: current ? workspacePageIdsOf(current) : [],
          context: updateWorkspaceViewContext(
            effectiveWorkspaceViewContext(previous, current),
            patch,
          ),
        };
      });
    },
    [],
  );
  const viewContextValue = useMemo<WorkspaceViewContextValue>(
    () => ({ viewContext, updateViewContext }),
    [updateViewContext, viewContext],
  );
  const documentHealthDocumentIdRef = useRef<string | null>(null);

  const commit = useCallback((next: WorkspaceDocumentRuntime | null) => {
    documentRef.current = next;
    setDocument(next);
    return next;
  }, []);

  const syncHistory = useCallback((history: WorkspaceRevisionHistory | null) => {
    historyRef.current = history;
    if (!history) {
      setGlobalHistory(EMPTY_GLOBAL_HISTORY);
      return;
    }
    setGlobalHistory({
      connected: true,
      canUndo: canUndoWorkspaceCheckpoint(history),
      canRedo: canRedoWorkspaceCheckpoint(history),
      checkpointCount: history.checkpoints.length,
      cursor: history.cursor,
    });
  }, []);

  const setContinuationTargetSafely = useCallback((area: WorkspaceArea | null) => {
    continuationTargetRef.current = area;
    setContinuationTarget(area);
  }, []);

  const reportDocumentHealth = useCallback(
    (facts: WorkspaceDocumentHealthFacts, documentId?: string) => {
      if (
        documentId &&
        documentHealthDocumentIdRef.current !== documentId
      ) {
        documentHealthDocumentIdRef.current = documentId;
        setDocumentHealth(facts);
        return;
      }
      setDocumentHealth((current) => ({ ...current, ...facts }));
    },
    [],
  );

  const startDocument = useCallback(
    (input: StartWorkspaceDocumentInput) => {
      const id = createId("workspace");
      syncHistory(null);
      setDraftUnsavedChanges(false);
      documentHealthDocumentIdRef.current = null;
      setDocumentHealth({});
      setContinuationTargetSafely(null);
      return commit(
        createWorkspaceRuntime({
          id,
          sourceId: createId("source"),
          fileName: input.fileName,
          bytes: input.bytes,
          pageCount: input.pageCount,
          initialArea: input.initialArea,
        }),
      )!;
    },
    [commit, setContinuationTargetSafely, syncHistory],
  );

  const adoptDocument = useCallback(
    (input: AdoptWorkspaceDocumentInput) => {
      const current = documentRef.current;
      const continuesCurrentDocument =
        current?.session.state.document.id === input.document.id;

      if (current && continuesCurrentDocument) {
        // This binding exists to register the first validated upload. Once the
        // same document is already open, a source-tool re-render must not
        // overwrite an intentional navigation area (for example Pages -> Finish)
        // or clear the pending continuation target before the destination reads it.
        return current;
      }

      const session = createDocumentSession({
        id: `session:${input.document.id}`,
        document: input.document,
        initialArea: input.area,
      });
      const next = createWorkspaceRuntimeFromSession({
        id: createId("workspace"),
        fileName: input.fileName,
        bytes: input.bytes,
        pageCount: input.pageCount,
        area: input.area,
        session,
      });
      if (documentHealthDocumentIdRef.current !== input.document.id) {
        documentHealthDocumentIdRef.current = input.document.id;
        setDocumentHealth({});
      }
      syncHistory(createWorkspaceRevisionHistory(next));
      setContinuationTargetSafely(null);
      return commit(next)!;
    },
    [commit, setContinuationTargetSafely, syncHistory],
  );

  const syncRevision = useCallback(
    (input: SyncWorkspaceRevisionInput) => {
      const current = documentRef.current;
      const continuesCurrentDocument =
        current?.session.state.document.id === input.session.state.document.id;
      let next: WorkspaceDocumentRuntime;

      if (current && continuesCurrentDocument) {
        const session = mergeWorkspaceSessions(
          current.session,
          input.session,
          input.area,
        );
        if (matchesMaterializedRevision(current, input)) {
          next = updateWorkspaceRuntimeSession(current, session);
          const history = historyRef.current;
          if (history) {
            syncHistory(replaceCurrentWorkspaceCheckpoint(history, next));
          }
        } else {
          next = publishWorkspaceRevision(current, {
            expectedRevision: current.revision.number,
            bytes: input.bytes,
            fileName: input.fileName,
            pageCount: input.pageCount,
            area: input.area,
            document: input.session.state.document,
            session,
          });
          const history = historyRef.current;
          syncHistory(
            history
              ? appendWorkspaceCheckpoint(history, next)
              : createWorkspaceRevisionHistory(next),
          );
        }
      } else {
        next = createWorkspaceRuntimeFromSession({
          id: createId("workspace"),
          fileName: input.fileName,
          bytes: input.bytes,
          pageCount: input.pageCount,
          area: input.area,
          session: input.session,
        });
        if (
          documentHealthDocumentIdRef.current !==
          input.session.state.document.id
        ) {
          documentHealthDocumentIdRef.current =
            input.session.state.document.id;
          setDocumentHealth({});
        }
        syncHistory(createWorkspaceRevisionHistory(next));
      }

      setContinuationTargetSafely(null);
      return commit(next)!;
    },
    [commit, setContinuationTargetSafely, syncHistory],
  );

  const publishRevision = useCallback(
    (input: PublishSharedRevisionInput) => {
      const current = documentRef.current;
      if (!current) return null;

      const next = publishWorkspaceRevision(current, {
        ...input,
        expectedRevision:
          input.expectedRevision ?? current.revision.number,
      });
      const history = historyRef.current;
      if (history) {
        syncHistory(appendWorkspaceCheckpoint(history, next));
      }
      return commit(next);
    },
    [commit, syncHistory],
  );

  const replaceSession = useCallback(
    (session: DocumentSession) => {
      const current = documentRef.current;
      if (!current) return null;
      const next = updateWorkspaceRuntimeSession(current, session);
      const history = historyRef.current;
      if (history) {
        syncHistory(replaceCurrentWorkspaceCheckpoint(history, next));
      }
      return commit(next);
    },
    [commit, syncHistory],
  );

  const stageContinuation = useCallback(
    (input: StageWorkspaceContinuationInput) => {
      const current = documentRef.current;
      let next: WorkspaceDocumentRuntime;
      const continuesCurrentDocument =
        current?.session.state.document.id === input.session.state.document.id;

      if (current && continuesCurrentDocument) {
        const session = mergeWorkspaceSessions(
          current.session,
          input.session,
          input.target,
        );
        next = matchesMaterializedRevision(current, input)
          ? updateWorkspaceRuntimeSession(current, session)
          : publishWorkspaceRevision(current, {
              expectedRevision: current.revision.number,
              bytes: input.bytes,
              fileName: input.fileName,
              pageCount: input.pageCount,
              area: input.target,
              document: input.session.state.document,
              session,
            });
      } else {
        next = createWorkspaceRuntimeFromSession({
          id: createId("workspace"),
          fileName: input.fileName,
          bytes: input.bytes,
          pageCount: input.pageCount,
          area: input.target,
          session: input.session,
        });
      }

      assertContinuationTransfer(current, input, next);
      if (
        documentHealthDocumentIdRef.current !==
        next.session.state.document.id
      ) {
        documentHealthDocumentIdRef.current =
          next.session.state.document.id;
        setDocumentHealth({});
      }
      const history = historyRef.current;
      const continuesSameDocument =
        current &&
        current.session.state.document.id === next.session.state.document.id;
      const revisionAdvanced =
        current && next.revision.number > current.revision.number;
      if (history && continuesSameDocument) {
        syncHistory(
          revisionAdvanced
            ? appendWorkspaceCheckpoint(history, next)
            : replaceCurrentWorkspaceCheckpoint(history, next),
        );
      } else if (continuesSameDocument) {
        syncHistory(
          revisionAdvanced
            ? appendWorkspaceCheckpoint(
                createWorkspaceRevisionHistory(current),
                next,
              )
            : createWorkspaceRevisionHistory(next),
        );
      } else {
        syncHistory(createWorkspaceRevisionHistory(next));
      }
      commit(next);
      setContinuationTargetSafely(input.target);
      return next;
    },
    [commit, setContinuationTargetSafely, syncHistory],
  );

  const takeContinuation = useCallback((target: WorkspaceArea) => {
    const current = documentRef.current;
    if (!current || continuationTargetRef.current !== target) return null;

    setContinuationTargetSafely(null);
    return {
      file: new File(
        [workspaceRuntimeBytes(current)],
        current.revision.fileName,
        { type: "application/pdf" },
      ),
      runtime: current,
    };
  }, [setContinuationTargetSafely]);

  const continueCurrent = useCallback(
    (target: WorkspaceArea) => {
      const current = documentRef.current;
      if (!current) return null;
      const next = updateWorkspaceRuntimeSession(
        current,
        setWorkspaceArea(current.session, target),
      );
      const history = historyRef.current;
      if (history) {
        syncHistory(replaceCurrentWorkspaceCheckpoint(history, next));
      }
      commit(next);
      setContinuationTargetSafely(target);
      return next;
    },
    [commit, setContinuationTargetSafely, syncHistory],
  );

  const undoWorkspace = useCallback(() => {
    const history = historyRef.current;
    if (!history || !canUndoWorkspaceCheckpoint(history)) return null;
    const nextHistory = undoWorkspaceCheckpoint(history);
    const restored = currentWorkspaceCheckpoint(nextHistory);
    syncHistory(nextHistory);
    commit(restored);
    setContinuationTargetSafely(restored.session.state.activeArea);
    return restored;
  }, [commit, setContinuationTargetSafely, syncHistory]);

  const redoWorkspace = useCallback(() => {
    const history = historyRef.current;
    if (!history || !canRedoWorkspaceCheckpoint(history)) return null;
    const nextHistory = redoWorkspaceCheckpoint(history);
    const restored = currentWorkspaceCheckpoint(nextHistory);
    syncHistory(nextHistory);
    commit(restored);
    setContinuationTargetSafely(restored.session.state.activeArea);
    return restored;
  }, [commit, setContinuationTargetSafely, syncHistory]);

  const fileForCurrentRevision = useCallback(() => {
    const current = documentRef.current;
    if (!current) return null;
    return new File(
      [workspaceRuntimeBytes(current)],
      current.revision.fileName,
      { type: "application/pdf" },
    );
  }, []);

  const clearDocument = useCallback(() => {
    setContinuationTargetSafely(null);
    syncHistory(null);
    setDraftUnsavedChanges(false);
    setDraftHistory(null);
    documentHealthDocumentIdRef.current = null;
    setDocumentHealth({});
    commit(null);
  }, [commit, setContinuationTargetSafely, syncHistory]);

  const value = useMemo<WorkspaceDocumentContextValue>(
    () => ({
      document,
      continuationTarget,
      globalHistory,
      draftHistory,
      registerDraftHistory,
      documentHealth,
      draftUnsavedChanges,
      reportDraftUnsavedChanges,
      reportDocumentHealth,
      undoWorkspace,
      redoWorkspace,
      startDocument,
      adoptDocument,
      syncRevision,
      publishRevision,
      replaceSession,
      stageContinuation,
      takeContinuation,
      continueCurrent,
      fileForCurrentRevision,
      clearDocument,
    }),
    [
      clearDocument,
      continuationTarget,
      continueCurrent,
      document,
      documentHealth,
      draftHistory,
      draftUnsavedChanges,
      fileForCurrentRevision,
      globalHistory,
      registerDraftHistory,
      redoWorkspace,
      reportDraftUnsavedChanges,
      reportDocumentHealth,
      publishRevision,
      replaceSession,
      stageContinuation,
      startDocument,
      adoptDocument,
      syncRevision,
      takeContinuation,
      undoWorkspace,
    ],
  );

  return (
    <WorkspaceDocumentContext.Provider value={value}>
      <WorkspaceViewContextState.Provider value={viewContextValue}>
        {children}
      </WorkspaceViewContextState.Provider>
    </WorkspaceDocumentContext.Provider>
  );
}

export function useOptionalWorkspaceDocument(): WorkspaceDocumentContextValue | null {
  return useContext(WorkspaceDocumentContext);
}

/**
 * Registers a tool's local draft undo/redo with the unified header so
 * the header is the only visible Undo/Redo while draft history stays
 * fully functional. Cleanup only clears this binding's registration.
 */
export function WorkspaceDraftHistoryBinding({
  canUndo,
  canRedo,
  undo,
  redo,
}: WorkspaceDraftHistory) {
  const { registerDraftHistory } = useWorkspaceDocument();
  // Tool undo/redo callbacks change identity every render; registering
  // them directly would set provider state on every render and loop.
  // Keep the latest callbacks in a ref and re-register only when the
  // availability booleans actually change.
  const handlerRef = useRef({ undo, redo });
  useEffect(() => {
    handlerRef.current = { undo, redo };
  }, [redo, undo]);
  useEffect(() => {
    registerDraftHistory({
      canUndo,
      canRedo,
      undo: () => handlerRef.current.undo(),
      redo: () => handlerRef.current.redo(),
    });
    return () => registerDraftHistory(null);
  }, [canRedo, canUndo, registerDraftHistory]);
  return null;
}

export function useWorkspaceDocument(): WorkspaceDocumentContextValue {
  const context = useContext(WorkspaceDocumentContext);
  if (!context) {
    throw new Error(
      "useWorkspaceDocument must be used inside WorkspaceDocumentProvider.",
    );
  }
  return context;
}

export function useWorkspaceViewContext(): WorkspaceViewContextValue {
  const context = useContext(WorkspaceViewContextState);
  if (!context) {
    throw new Error(
      "useWorkspaceViewContext must be used inside WorkspaceDocumentProvider.",
    );
  }
  return context;
}
