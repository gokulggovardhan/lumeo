import type { ActionState } from "@/lib/admin/validation";

// Shared contract for mutating admin forms (Admin Batch A1).
//
// Every FormData server action already returns { ok, message }; the old
// helper cast that result to void, so saves were silent on success AND
// failure. Actions keep their existing signature — AdminActionForm awaits
// the result and surfaces it through AdminFeedbackProvider. Nothing here
// may reintroduce a void cast: a missing/garbage result is a visible
// error (normalizeAdminActionResult), never silent success.

export type AdminActionState = ActionState;

// Some actions (errors lifecycle) return undefined on early-exit paths;
// normalizeAdminActionResult turns that into a visible error, never silence.
export type AdminServerAction = (
  formData: FormData,
) => Promise<AdminActionState | undefined>;

export const ADMIN_ACTION_UNEXPECTED_ERROR: AdminActionState = {
  ok: false,
  message: "Something went wrong. Try again.",
};

export function normalizeAdminActionResult(
  result: unknown,
): AdminActionState {
  if (
    result &&
    typeof result === "object" &&
    "ok" in result &&
    typeof (result as { ok: unknown }).ok === "boolean" &&
    "message" in result &&
    typeof (result as { message: unknown }).message === "string"
  ) {
    const { ok, message } = result as AdminActionState;
    return { ok, message };
  }
  return ADMIN_ACTION_UNEXPECTED_ERROR;
}

/**
 * Admin C1: result for a mutation whose audit-log write has completed.
 * The mutation commits before writeAuditLog runs, so an audit failure
 * means the change is live but unrecorded — never silent success and
 * never "save failed". ok:false renders as a persistent error banner;
 * the admin must not repeat the action (toggle/delete/member-add would
 * double-apply or mislead). Fail-visible, not atomic (C2 migration).
 */
export function auditedActionState(
  successMessage: string,
  auditOk: boolean,
): AdminActionState {
  if (auditOk) return { ok: true, message: successMessage };
  return {
    ok: false,
    message: `${successMessage} Audit log could not be recorded — the change is live but unrecorded. Check Audit Log; do not repeat the action.`,
  };
}

/** One visible line per save: "✓ Announcement saved." / "Error: …". */
export function formatAdminFeedback(state: AdminActionState): string {
  const message = state.message.trim();
  if (state.ok) return `✓ ${message || "Saved."}`;
  return `Error: ${message || ADMIN_ACTION_UNEXPECTED_ERROR.message}`;
}

/**
 * requireAdmin() redirects to /admin/login when the session is gone.
 * That control-flow throw must reach Next.js, not become an error banner.
 */
export function isNextRedirectError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("digest" in error)) {
    return false;
  }
  const digest = (error as { digest: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND"))
  );
}
