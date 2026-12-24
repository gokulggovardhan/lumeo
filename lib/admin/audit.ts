import "server-only";

import { createClient } from "@/lib/supabase/server";
import { captureServerError } from "@/lib/errors/server";
import type { Json } from "@/lib/supabase/database.types";

export async function writeAuditLog({
  action,
  entityType,
  entityId,
  summary,
  changes = null,
}: {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  changes?: Json | null;
}) {
  try {
    const supabase = await createClient();

    const { error } = await supabase.rpc("write_audit_log", {
      action: action.slice(0, 120),
      entity_type: entityType.slice(0, 80),
      entity_id: entityId ? entityId.slice(0, 120) : null,
      summary: summary.slice(0, 500),
      changes,
    });

    if (error) {
      // Admin C1: an audit failure must be alert-visible (Errors page +
      // Overview attention), not silent. Action/entity type only — never
      // summary, changes, or entity id (PII/content stay out of the inbox).
      void captureServerError({
        message: `Admin audit log write failed for ${action.slice(0, 120)}/${entityType.slice(0, 80)}`,
        route: "/admin/audit",
        component: "writeAuditLog",
        source: "server_action",
        severity: "high",
      });
      return { ok: false as const };
    }

    return { ok: true as const };
  } catch {
    // A thrown failure (client creation or RPC throw) is the same audit
    // failure as a returned error: the caller's mutation is already live,
    // so it must resolve to ok:false (live-but-unrecorded wording, caller
    // revalidation still runs) instead of propagating as a generic retry
    // prompt. Fixed message with bounded action/entity type only — the
    // raw thrown value is never included, as it could carry content/PII.
    void captureServerError({
      message: `Admin audit log write failed for ${action.slice(0, 120)}/${entityType.slice(0, 80)}`,
      route: "/admin/audit",
      component: "writeAuditLog",
      source: "server_action",
      severity: "high",
    });
    return { ok: false as const };
  }
}
