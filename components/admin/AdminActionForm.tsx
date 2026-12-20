"use client";

import { useActionState, type ReactNode } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedback";
import {
  ADMIN_ACTION_UNEXPECTED_ERROR,
  isNextRedirectError,
  normalizeAdminActionResult,
  type AdminActionState,
  type AdminServerAction,
} from "@/lib/admin/form-action";

// The one way mutating admin forms submit (A1). The server action keeps
// its (formData) => { ok, message } signature; this wrapper awaits it
// and pushes the result to the layout-level banner BEFORE returning the
// action state, so feedback survives revalidation unmounting this form
// (row deleted / status transitioned). Pending state is unchanged:
// useFormStatus in AdminSubmitButton / MaintenanceModeSubmitButton
// still tracks this form, and detached forms (Tools rows, fields and
// button associated by form={id}) register pending by id so their
// external button can show it too.
//
// Trade-off, deliberate: wrapping the server action in a client
// function gives up no-JS progressive enhancement for these forms.
// The admin already requires JS (session boundary, confirm dialogs,
// maintenance hydration gate, inbox realtime); in exchange every save
// — including deletes and unexpected throws — ends in visible
// "✓ …" or "Error: …" instead of silence.
export function AdminActionForm({
  action,
  id,
  className,
  "aria-label": ariaLabel,
  children,
}: {
  action: AdminServerAction;
  id?: string;
  className?: string;
  "aria-label"?: string;
  children?: ReactNode;
}) {
  const { showFeedback, setFormPending } = useAdminFeedback();

  const [, formAction] = useActionState<AdminActionState | null, FormData>(
    async (_previousState, formData) => {
      if (id) setFormPending(id, true);
      try {
        const result = normalizeAdminActionResult(await action(formData));
        showFeedback(result);
        return result;
      } catch (error) {
        if (isNextRedirectError(error)) throw error;
        const result = ADMIN_ACTION_UNEXPECTED_ERROR;
        showFeedback(result);
        return result;
      } finally {
        if (id) setFormPending(id, false);
      }
    },
    null,
  );

  return (
    <form id={id} action={formAction} className={className} aria-label={ariaLabel}>
      {children}
    </form>
  );
}
