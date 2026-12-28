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
export const GLOBAL_ERROR_MESSAGE = "Global route render failure";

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
  if (fields.source === "error_boundary" && fields.component === "GlobalError") {
    return {
      ...fields,
      message: GLOBAL_ERROR_MESSAGE,
      // Raw stack and per-route fingerprinting are what turned one
      // failure class into many rows; the same-origin page URL is
      // still recorded separately by the route handler.
      stack: null,
      route: null,
    };
  }
  return fields;
}
