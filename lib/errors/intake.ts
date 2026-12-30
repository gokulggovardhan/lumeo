/**
 * Canonicalisation for public error intake.
 *
 * The global (root-layout) error boundary is the one client caller that
 * claims `critical` severity. Its raw exception message and stack are
 * caller-controlled, privacy-sensitive, and volatile: every distinct
 * message used to become a distinct critical row in Admin. Like every
 * other Lumeo error boundary, it therefore reports one fixed category.
 *
 * This module only canonicalises the global-boundary report. Severity
 * trust is decided in the database RPC (`record_error_event`), which is
 * the authoritative boundary because the RPC is also directly callable
 * with the public anon key: untrusted callers are capped at `high`
 * there, while a service-role or active-admin caller keeps `critical`.
 * A genuine global failure stays fully visible as an open high-severity
 * row (critical for an admin session); it is never dropped.
 */
import { isStaleChunkLoadError, STALE_CHUNK_MESSAGE } from "./classification.ts";

export const GLOBAL_ERROR_MESSAGE = "Global route render failure";
export { STALE_CHUNK_MESSAGE };

const BOUNDARY_MESSAGES: Record<string, string> = {
  GlobalError: GLOBAL_ERROR_MESSAGE,
  RootErrorBoundary: "Public route render failure",
  PdfToolError: "PDF tool render failure",
  PdfToolsError: "PDF tools catalog render failure",
};

export type ErrorIntakeFields = {
  message: string;
  stack: string | null;
  route: string | null;
  component: string | null;
  source: string;
};

export function canonicalizeErrorIntake(
  fields: ErrorIntakeFields,
): ErrorIntakeFields {
  // Every error boundary reports a fixed category, never raw text.
  if (fields.source === "error_boundary" && fields.component) {
    const fixed = BOUNDARY_MESSAGES[fields.component];
    if (fixed) {
      return {
        ...fields,
        message: fixed,
        stack: null,
        route: fields.component === "GlobalError" ? null : fields.route,
      };
    }
    return { ...fields, message: "Route render failure", stack: null };
  }
  // Stale-deploy chunk failure from any source: one fixed category,
  // no raw chunk URL/stack, route-independent fingerprint.
  if (isStaleChunkLoadError(fields.message)) {
    return { ...fields, message: STALE_CHUNK_MESSAGE, stack: null, route: null };
  }
  return fields;
}
