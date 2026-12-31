import type {
  WorkspaceArea,
  WorkspaceLifecycle,
  WorkspaceOperationScope,
} from "./model.ts";

/**
 * Workspace compatibility + unsaved guard (Premium Refinement V1.0,
 * Batch C): pure decision model only. No React, no storage, no
 * analytics, no document content. The provider/UI own rendering and
 * navigation; this module only answers allow / confirm / block.
 *
 * Two different kinds of "unsaved" must never be conflated:
 * - draft: area-local work not yet materialized into revision bytes.
 *   Leaving the area destroys it, so navigation must confirm.
 * - session: committed operations not yet downloaded. The revision
 *   lives in the provider, so internal navigation loses nothing and
 *   must NOT prompt (beforeunload / clear-document still guard it).
 *
 * Compatibility reasons (whiteout, crop, sign, compress, add scope)
 * describe what an apply/download bakes into the file, so they are
 * assessed at apply/download time — never on merely entering an area.
 */

export type WorkspaceDraftState = "clean" | "dirty" | "unknown";

export type WorkspaceCompatibilityReason =
  | "draft-unsaved"
  | "draft-unknown"
  | "unsaved-document"
  | "compress-lossy"
  | "crop-box-privacy"
  | "add-bake-in-all-final"
  | "sign-flatten"
  | "edit-whiteout-not-redact";

export type WorkspaceGuardBlockReason = "export-in-progress";

export type WorkspaceGuardAction =
  | { kind: "navigate"; fromArea: WorkspaceArea; toArea: WorkspaceArea }
  | { kind: "apply"; area: WorkspaceArea }
  | { kind: "download" }
  | { kind: "clear-document" }
  | { kind: "history"; direction: "undo" | "redo" };

export type WorkspaceCompatibilitySignals = {
  /** A whiteout element exists (not true redaction). */
  hasWhiteout?: boolean;
  /** A crop box was applied (content outside it may still exist). */
  hasCropBox?: boolean;
  /** A placed signature/initials element exists. */
  hasSignature?: boolean;
};

export type WorkspaceGuardInput = {
  action: WorkspaceGuardAction;
  draftState: WorkspaceDraftState;
  /** Committed-but-not-downloaded operations exist. */
  sessionUnsavedChanges: boolean;
  lifecycle: WorkspaceLifecycle;
  /** Operation types already committed to the current revision. */
  operationTypes?: readonly string[];
  /** Scopes of the operation about to be applied (apply only). */
  pendingScopes?: readonly WorkspaceOperationScope[];
  signals?: WorkspaceCompatibilitySignals;
  /** Compatibility reasons already acknowledged for this document. */
  acknowledgedReasons?: readonly WorkspaceCompatibilityReason[];
  /** The area can materialize its draft on demand (Apply & continue). */
  canApplyDraft?: boolean;
  /** Draft undo/redo is registered, so history steps the draft first. */
  draftHistoryAvailable?: boolean;
};

export type WorkspaceGuardDecision =
  | { kind: "allow" }
  | {
      kind: "confirm";
      reasons: readonly WorkspaceCompatibilityReason[];
      /** Safe choice first; UI must default-focus "stay". */
      options: readonly ("stay" | "discard-draft" | "apply-draft" | "proceed")[];
    }
  | { kind: "block"; reason: WorkspaceGuardBlockReason };

const ALLOW: WorkspaceGuardDecision = { kind: "allow" };

/** Reasons that may be acknowledged once per document. Draft and
 * clear-document warnings are never suppressible. */
const ACKNOWLEDGEABLE: ReadonlySet<WorkspaceCompatibilityReason> = new Set([
  "compress-lossy",
  "crop-box-privacy",
  "add-bake-in-all-final",
  "sign-flatten",
  "edit-whiteout-not-redact",
]);

function confirm(
  reasons: readonly WorkspaceCompatibilityReason[],
  acknowledged: ReadonlySet<WorkspaceCompatibilityReason>,
  options: readonly ("stay" | "discard-draft" | "apply-draft" | "proceed")[],
): WorkspaceGuardDecision {
  const pending = reasons.filter(
    (reason) => !(ACKNOWLEDGEABLE.has(reason) && acknowledged.has(reason)),
  );
  return pending.length === 0
    ? ALLOW
    : { kind: "confirm", reasons: pending, options };
}

export function assessWorkspaceGuard(
  input: WorkspaceGuardInput,
): WorkspaceGuardDecision {
  const acknowledged = new Set(input.acknowledgedReasons ?? []);
  const operationTypes = input.operationTypes ?? [];
  const signals = input.signals ?? {};
  const { action } = input;

  if (input.lifecycle === "exporting") {
    return { kind: "block", reason: "export-in-progress" };
  }

  switch (action.kind) {
    case "navigate": {
      if (action.fromArea === action.toArea) return ALLOW;
      if (input.draftState === "clean") return ALLOW;
      const options = input.canApplyDraft
        ? (["stay", "apply-draft", "discard-draft"] as const)
        : (["stay", "discard-draft"] as const);
      return confirm(
        [input.draftState === "dirty" ? "draft-unsaved" : "draft-unknown"],
        acknowledged,
        options,
      );
    }
    case "history": {
      // Registered draft history is stepped first by the header, so a
      // dirty draft is exactly what undo/redo should act on.
      if (input.draftState === "clean" || input.draftHistoryAvailable) {
        return ALLOW;
      }
      return confirm(
        [input.draftState === "dirty" ? "draft-unsaved" : "draft-unknown"],
        acknowledged,
        ["stay", "discard-draft"],
      );
    }
    case "clear-document": {
      const reasons: WorkspaceCompatibilityReason[] = [];
      if (input.draftState === "dirty") reasons.push("draft-unsaved");
      if (input.draftState === "unknown") reasons.push("draft-unknown");
      if (input.sessionUnsavedChanges) reasons.push("unsaved-document");
      return confirm(reasons, acknowledged, ["stay", "proceed"]);
    }
    case "apply": {
      if (action.area === "optimize") {
        // First standalone compress: the Compress tool's own quality
        // choices carry the honesty copy; prompting again is fatigue.
        // Confirm only when compression bakes in earlier workspace
        // edits, or compresses an already-compressed revision.
        const bakesInEdits = operationTypes.some(
          (type) => type !== "optimize.compress",
        );
        const repeatCompress = operationTypes.includes("optimize.compress");
        return bakesInEdits || repeatCompress
          ? confirm(["compress-lossy"], acknowledged, ["stay", "proceed"])
          : ALLOW;
      }
      if (action.area === "enhance") {
        const allFinal = (input.pendingScopes ?? []).some(
          (scope) => scope.kind === "all-final-pages",
        );
        return allFinal
          ? confirm(
              ["add-bake-in-all-final"],
              acknowledged,
              ["stay", "proceed"],
            )
          : ALLOW;
      }
      return ALLOW;
    }
    case "download": {
      const reasons: WorkspaceCompatibilityReason[] = [];
      if (signals.hasWhiteout) reasons.push("edit-whiteout-not-redact");
      if (signals.hasCropBox) reasons.push("crop-box-privacy");
      if (signals.hasSignature) reasons.push("sign-flatten");
      return confirm(reasons, acknowledged, ["stay", "proceed"]);
    }
  }
}

/**
 * Exact user copy, single-sourced for the confirm dialog and tests.
 * Honesty rules: whiteout/crop never claim removal or redaction;
 * sign never claims a digital/cryptographic signature; compress
 * never claims quality is preserved.
 */
export const WORKSPACE_COMPATIBILITY_COPY: Record<
  WorkspaceCompatibilityReason,
  { title: string; body: string; proceedLabel: string }
> = {
  "draft-unsaved": {
    title: "Leave without applying?",
    body: "Your latest changes in this step have not been applied to the PDF yet. Leaving now will discard them.",
    proceedLabel: "Discard and continue",
  },
  "draft-unknown": {
    title: "Leave this step?",
    body: "Lumeo could not confirm whether this step has unapplied changes. Leaving now may discard them.",
    proceedLabel: "Leave anyway",
  },
  "unsaved-document": {
    title: "Start a new PDF?",
    body: "This PDF has changes that have not been downloaded. Starting a new PDF will discard them.",
    proceedLabel: "Discard and start new",
  },
  "compress-lossy": {
    title: "Compress this PDF?",
    body: "Compression reduces image quality to make the file smaller. Quality removed by compression cannot be restored in the downloaded file. You can still undo to the previous revision before downloading.",
    proceedLabel: "Compress",
  },
  "crop-box-privacy": {
    title: "Cropped area is hidden, not removed",
    body: "Cropping hides the area outside the crop box. Content there may still be present in the file and could be recovered. Do not rely on cropping to remove private information.",
    proceedLabel: "Download anyway",
  },
  "add-bake-in-all-final": {
    title: "Applies to the final pages",
    body: "This will be added to every page in the final PDF, including pages added later.",
    proceedLabel: "Add to all final pages",
  },
  "sign-flatten": {
    title: "Signature becomes part of the page",
    body: "Your signature is placed as a visible mark flattened into the page. It is not a digital or cryptographic signature, and it cannot be removed from the downloaded file.",
    proceedLabel: "Download",
  },
  "edit-whiteout-not-redact": {
    title: "Whiteout covers, it does not remove",
    body: "Whiteout covers content visually. The covered text or images may still be present in the file and could be recovered. Use Redact in Edit to remove content, and check the result before sharing.",
    proceedLabel: "Download anyway",
  },
};
