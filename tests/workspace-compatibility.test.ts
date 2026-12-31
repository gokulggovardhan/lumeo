import assert from "node:assert/strict";
import test from "node:test";
import {
  assessWorkspaceGuard,
  WORKSPACE_COMPATIBILITY_COPY,
  type WorkspaceGuardInput,
} from "../lib/pdf/workspace/compatibility.ts";

const base: WorkspaceGuardInput = {
  action: { kind: "navigate", fromArea: "edit", toArea: "pages" },
  draftState: "clean",
  sessionUnsavedChanges: false,
  lifecycle: "ready",
};

test("clean draft navigates freely; committed-but-undownloaded work never prompts on internal nav", () => {
  assert.deepEqual(assessWorkspaceGuard(base), { kind: "allow" });
  assert.deepEqual(
    assessWorkspaceGuard({ ...base, sessionUnsavedChanges: true }),
    { kind: "allow" },
  );
  assert.deepEqual(
    assessWorkspaceGuard({
      ...base,
      draftState: "dirty",
      action: { kind: "navigate", fromArea: "edit", toArea: "edit" },
    }),
    { kind: "allow" },
  );
});

test("dirty or unknown draft confirms before leaving, stay is the safe default", () => {
  const dirty = assessWorkspaceGuard({ ...base, draftState: "dirty" });
  assert.equal(dirty.kind, "confirm");
  if (dirty.kind === "confirm") {
    assert.deepEqual(dirty.reasons, ["draft-unsaved"]);
    assert.deepEqual(dirty.options, ["stay", "discard-draft"]);
  }
  const unknown = assessWorkspaceGuard({ ...base, draftState: "unknown" });
  assert.equal(unknown.kind, "confirm");
  if (unknown.kind === "confirm") {
    assert.deepEqual(unknown.reasons, ["draft-unknown"]);
  }
  const applyable = assessWorkspaceGuard({
    ...base,
    draftState: "dirty",
    canApplyDraft: true,
  });
  assert.equal(applyable.kind, "confirm");
  if (applyable.kind === "confirm") {
    assert.deepEqual(applyable.options, [
      "stay",
      "apply-draft",
      "discard-draft",
    ]);
  }
});

test("export in progress blocks every guarded action", () => {
  for (const action of [
    { kind: "navigate", fromArea: "edit", toArea: "export" },
    { kind: "download" },
    { kind: "clear-document" },
  ] as const) {
    assert.deepEqual(
      assessWorkspaceGuard({ ...base, action, lifecycle: "exporting" }),
      { kind: "block", reason: "export-in-progress" },
    );
  }
});

test("clear-document guards draft and undownloaded work, and is never suppressible", () => {
  const decision = assessWorkspaceGuard({
    ...base,
    action: { kind: "clear-document" },
    draftState: "dirty",
    sessionUnsavedChanges: true,
    acknowledgedReasons: ["draft-unsaved", "unsaved-document"],
  });
  assert.equal(decision.kind, "confirm");
  if (decision.kind === "confirm") {
    assert.deepEqual(decision.reasons, ["draft-unsaved", "unsaved-document"]);
  }
  assert.deepEqual(
    assessWorkspaceGuard({ ...base, action: { kind: "clear-document" } }),
    { kind: "allow" },
  );
});

test("history steps a registered draft first, otherwise confirms", () => {
  const action = { kind: "history", direction: "undo" } as const;
  assert.deepEqual(
    assessWorkspaceGuard({
      ...base,
      action,
      draftState: "dirty",
      draftHistoryAvailable: true,
    }),
    { kind: "allow" },
  );
  assert.equal(
    assessWorkspaceGuard({ ...base, action, draftState: "dirty" }).kind,
    "confirm",
  );
});

test("compress confirms only when it bakes in edits or repeats; add confirms only for all-final-pages", () => {
  const compress = { kind: "apply", area: "optimize" } as const;
  assert.deepEqual(assessWorkspaceGuard({ ...base, action: compress }), {
    kind: "allow",
  });
  for (const operationTypes of [["insert-element"], ["optimize.compress"]]) {
    const decision = assessWorkspaceGuard({
      ...base,
      action: compress,
      operationTypes,
    });
    assert.equal(decision.kind, "confirm");
    if (decision.kind === "confirm") {
      assert.deepEqual(decision.reasons, ["compress-lossy"]);
    }
  }
  const add = { kind: "apply", area: "enhance" } as const;
  assert.deepEqual(
    assessWorkspaceGuard({
      ...base,
      action: add,
      pendingScopes: [{ kind: "document" }],
    }),
    { kind: "allow" },
  );
  const allFinal = assessWorkspaceGuard({
    ...base,
    action: add,
    pendingScopes: [{ kind: "all-final-pages" }],
  });
  assert.equal(allFinal.kind, "confirm");
  if (allFinal.kind === "confirm") {
    assert.deepEqual(allFinal.reasons, ["add-bake-in-all-final"]);
  }
});

test("download surfaces whiteout, crop and sign honesty once per document", () => {
  const download = { kind: "download" } as const;
  const signals = { hasWhiteout: true, hasCropBox: true, hasSignature: true };
  const decision = assessWorkspaceGuard({ ...base, action: download, signals });
  assert.equal(decision.kind, "confirm");
  if (decision.kind === "confirm") {
    assert.deepEqual(decision.reasons, [
      "edit-whiteout-not-redact",
      "crop-box-privacy",
      "sign-flatten",
    ]);
  }
  assert.deepEqual(
    assessWorkspaceGuard({
      ...base,
      action: download,
      signals,
      acknowledgedReasons: [
        "edit-whiteout-not-redact",
        "crop-box-privacy",
        "sign-flatten",
      ],
    }),
    { kind: "allow" },
  );
  assert.deepEqual(assessWorkspaceGuard({ ...base, action: download }), {
    kind: "allow",
  });
});

test("copy never claims redaction, removal, digital signature or preserved quality", () => {
  const all = Object.values(WORKSPACE_COMPATIBILITY_COPY)
    .map((copy) => `${copy.title} ${copy.body}`)
    .join(" ");
  assert.match(all, /not a digital or cryptographic signature/);
  assert.match(all, /covers, it does not remove/);
  assert.match(all, /hidden, not removed/);
  assert.doesNotMatch(
    all,
    /securely (redacted|removed)|permanently (redacted|removed|deleted)|legally binding|lossless|quality is preserved/i,
  );
});
