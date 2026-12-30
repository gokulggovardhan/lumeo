import Link from "next/link";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminMetricCard } from "@/components/admin/AdminMetricCard";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminSectionCard } from "@/components/admin/AdminSectionCard";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminSubmitButton } from "@/components/admin/AdminSubmitButton";
import { requireAdmin } from "@/lib/admin/auth";
import { sanitizeErrorDiagnostic } from "@/lib/admin/error-display";
import { getErrorLogPage, getErrorLogSummary } from "@/lib/admin/errors";
import { groupOpenErrors } from "@/lib/admin/error-groups";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import {
  acknowledgeErrorLog,
  ignoreErrorLog,
  markErrorFixDeployed,
  markErrorGroupFixDeployed,
  reopenErrorLog,
  resolveErrorLog,
} from "@/app/admin/(protected)/errors/actions";
import { pageNumber } from "@/lib/admin/pagination";
import { canManageErrors, canViewErrors } from "@/lib/admin/permissions";
import { formatAdminDateTime } from "@/lib/admin/timezone";
import type {
  ErrorLog,
  ErrorSeverity,
  ErrorSource,
  ErrorStatus,
} from "@/lib/supabase/database.types";

const PAGE_SIZE = 50;
const statuses: ErrorStatus[] = [
  "open",
  "acknowledged",
  "fixed_pending_verification",
  "resolved",
  "ignored",
];
const severities: ErrorSeverity[] = ["low", "medium", "high", "critical"];
const sources: ErrorSource[] = ["client", "server_action", "route_handler", "error_boundary", "unhandled_rejection"];
const sorts = ["recent", "oldest", "occurrences"] as const;

const severityTone: Record<ErrorSeverity, "success" | "warning" | "danger" | "neutral"> = {
  low: "neutral",
  medium: "warning",
  high: "danger",
  critical: "danger",
};

const statusTone: Record<ErrorStatus, "success" | "warning" | "danger" | "neutral"> = {
  open: "warning",
  acknowledged: "neutral",
  fixed_pending_verification: "warning",
  resolved: "success",
  ignored: "neutral",
};

function statusLabel(log: ErrorLog) {
  if (log.status === "fixed_pending_verification") return "fixed · verifying";
  if (log.status === "resolved") {
    return log.resolution_provenance === "legacy_manual"
      ? "resolved · legacy"
      : "resolved · verified";
  }
  return log.status;
}

function buildQuery(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export default async function ErrorsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    page?: string;
    status?: string;
    severity?: string;
    source?: string;
    search?: string;
    route?: string;
    sort?: string;
  }>;
}) {
  const admin = await requireAdmin();
  const params = (await searchParams) ?? {};

  if (!canViewErrors(admin.role)) {
    return (
      <div className="space-y-7">
        <AdminPageHeader eyebrow="Operations" title="Errors" description="App errors, grouped by route and message." />
        <AdminEmptyState title="No access" description="Your role does not have permission to view this page." />
      </div>
    );
  }

  const canManage = canManageErrors(admin.role);
  const page = pageNumber(params.page);
  const status = statuses.includes(params.status as ErrorStatus) ? (params.status as ErrorStatus) : undefined;
  const severity = severities.includes(params.severity as ErrorSeverity) ? (params.severity as ErrorSeverity) : undefined;
  const source = sources.includes(params.source as ErrorSource) ? (params.source as ErrorSource) : undefined;
  const search = params.search?.trim().slice(0, 120) || undefined;
  const route = params.route?.trim().slice(0, 200) || undefined;
  const sort = sorts.includes(params.sort as (typeof sorts)[number])
    ? (params.sort as (typeof sorts)[number])
    : "recent";

  const [summary, logs, openLogs, ackLogs] = await Promise.all([
    getErrorLogSummary(),
    getErrorLogPage(PAGE_SIZE, (page - 1) * PAGE_SIZE, { status, severity, source, search, route, sort }),
    getErrorLogPage(100, 0, { status: "open" }),
    getErrorLogPage(100, 0, { status: "acknowledged" }),
  ]);
  const errorGroups = groupOpenErrors([
    ...(openLogs.error ? [] : openLogs.data.rows),
    ...(ackLogs.error ? [] : ackLogs.data.rows),
  ]);

  if (summary.error || logs.error) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Operations"
          title="Errors"
          description="Client and server error monitoring."
        />
        <AdminEmptyState
          title="Errors Unavailable"
          description="No zero counts are shown for failed data."
        />
      </div>
    );
  }

  const carryParams = {
    status: params.status,
    severity: params.severity,
    source: params.source,
    search: params.search,
    route: params.route,
    sort: params.sort,
  };
  const pageStart = logs.data.rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const pageEnd = logs.data.rows.length === 0 ? 0 : pageStart + logs.data.rows.length - 1;

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Operations"
        title="Errors"
        description="Grouped by route and message. Fix, deploy, verify."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <AdminMetricCard label="Open" value={summary.data.openCount} detail="Not yet verified fixed." tone="warning" />
        <AdminMetricCard label="Critical (open)" value={summary.data.criticalOpenCount} detail="Highest severity, open." tone="danger" />
        <AdminMetricCard label="Verifying" value={summary.data.verifyingCount} detail="Fix live, waiting 24h clean." tone="warning" />
        <AdminMetricCard label="Verified resolved" value={summary.data.verifiedResolvedCount} detail="Passed 24h clean." tone="success" />
        <AdminMetricCard label="Legacy resolved" value={summary.data.legacyResolvedCount} detail="Resolved before verification existed." tone="neutral" />
        <AdminMetricCard label="Occurrences" value={summary.data.totalOccurrences} detail="All errors, all time." tone="neutral" />
      </div>

      {errorGroups.length > 0 && (
        <AdminSectionCard title="Open groups" description="One fix per group. Stale groups (not seen 7+ days) can record the deployed fix together; then 24h clean verification. Recent groups: investigate per row.">
          <ul className="space-y-3">
            {errorGroups.map((group) => (
              <li key={group.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] px-4 py-3">
                <span className="text-sm text-[var(--text-primary)]">
                  <strong>{group.label}</strong> · {group.rows} rows · {group.occurrences} occurrences · last seen {formatAdminDateTime(group.lastSeenAt)}
                </span>
                {canManage && group.staleEligible ? (
                  <AdminActionForm action={markErrorGroupFixDeployed}>
                    <input type="hidden" name="ids" value={group.ids.join(",")} />
                    <AdminSubmitButton variant="primary" pendingLabel="Saving...">Mark group fix deployed</AdminSubmitButton>
                  </AdminActionForm>
                ) : (
                  <span className="text-sm text-[var(--text-secondary)]">{group.staleEligible ? "Stale" : "Recent — investigate"}</span>
                )}
              </li>
            ))}
          </ul>
        </AdminSectionCard>
      )}

      <AdminSectionCard title="Filters">
        <form method="get" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Message contains
            <input
              type="text"
              name="search"
              defaultValue={params.search}
              placeholder="e.g. Failed to fetch"
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base text-[var(--lumeo-paper-50)] placeholder:text-[var(--lumeo-paper-600)] sm:text-sm"
            />
          </label>
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Route contains
            <input
              type="text"
              name="route"
              defaultValue={params.route}
              placeholder="e.g. /pdf/merge"
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base text-[var(--lumeo-paper-50)] placeholder:text-[var(--lumeo-paper-600)] sm:text-sm"
            />
          </label>
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Status
            <select
              name="status"
              defaultValue={params.status ?? ""}
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base sm:text-sm"
            >
              <option value="">All</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Severity
            <select
              name="severity"
              defaultValue={params.severity ?? ""}
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-sm"
            >
              <option value="">All</option>
              {severities.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Source
            <select
              name="source"
              defaultValue={params.source ?? ""}
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base sm:text-sm"
            >
              <option value="">All</option>
              {sources.map((value) => (
                <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-[var(--text-primary)]">
            Order
            <select
              name="sort"
              defaultValue={sort}
              className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base sm:text-sm"
            >
              <option value="recent">Newest activity</option>
              <option value="occurrences">Most occurrences</option>
              <option value="oldest">Oldest activity</option>
            </select>
          </label>
          <div className="flex items-end gap-3">
            <button type="submit" className="min-h-11 rounded-xl bg-[var(--emerald-600)] px-5 text-sm font-semibold text-[var(--text-on-accent)] transition hover:bg-[var(--emerald-500)]">
              Apply filters
            </button>
            {(params.status || params.severity || params.source || params.search || params.route || params.sort) && (
              <Link href="/admin/errors" className="min-h-11 rounded-xl border border-[var(--border-subtle)] px-5 text-sm font-semibold leading-[2.75rem] text-[var(--text-secondary)]">
                Clear
              </Link>
            )}
          </div>
        </form>
      </AdminSectionCard>

      <AdminSectionCard title="Error log" description={`Showing ${pageStart}–${pageEnd} of ${logs.data.total} matching records. Workflow: Acknowledge, deploy the fix, mark Fix deployed, then Resolve after 24h without recurrence.`}>
        <AdminDataTable
          columns={["Severity", "Message", "Route", "Occurrences", "First seen (IST)", "Last seen (IST)", "Status", canManage ? "Actions" : "" ].filter(Boolean)}
          rows={logs.data.rows.map((log) => {
            const safeMessage = sanitizeErrorDiagnostic(log.message, 2000) ?? "Unknown error";
            const safeStack = sanitizeErrorDiagnostic(log.stack, 4000);
            const cells: React.ReactNode[] = [
              <AdminStatusBadge key="severity" tone={severityTone[log.severity]}>{log.severity}</AdminStatusBadge>,
              <details key="message" className="max-w-md">
                <summary className="cursor-pointer font-semibold text-[var(--text-primary)]">{safeMessage}</summary>
                {safeStack && (
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[rgba(var(--lumeo-paper-rgb),0.04)] p-3 text-xs leading-5 text-[var(--text-secondary)]">
                    <code>{safeStack}</code>
                  </pre>
                )}
                <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">
                  {log.source} · {log.browser_family ?? "Unknown browser"} · {log.operating_system ?? "Unknown OS"} · {log.device_class ?? "Unknown device"}
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                  Last build: {log.git_sha?.slice(0, 12) ?? "Unknown"}
                  {log.last_fix_sha ? ` · Fix: ${log.last_fix_sha.slice(0, 12)}` : ""}
                  {log.verified_at ? ` · Verified: ${formatAdminDateTime(log.verified_at)}` : ""}
                  {log.resolution_provenance === "legacy_manual" ? " · Legacy resolution" : ""}
                  {log.recurrence_after_fix ? " · Recurred after fix" : ""}
                </p>
              </details>,
              log.route ?? "—",
              log.occurrence_count,
              formatAdminDateTime(log.first_seen_at),
              formatAdminDateTime(log.last_seen_at),
              <AdminStatusBadge key="status" tone={statusTone[log.status]}>{statusLabel(log)}</AdminStatusBadge>,
            ];

            if (canManage) {
              cells.push(
                <div key="actions" className="flex flex-wrap gap-2">
                  {log.status === "open" && (
                    <AdminActionForm action={acknowledgeErrorLog}>
                      <input type="hidden" name="id" value={log.id} />
                      <AdminSubmitButton variant="secondary" pendingLabel="Saving...">Acknowledge</AdminSubmitButton>
                    </AdminActionForm>
                  )}
                  {(log.status === "open" || log.status === "acknowledged") && (
                    <AdminActionForm action={markErrorFixDeployed}>
                      <input type="hidden" name="id" value={log.id} />
                      <AdminSubmitButton variant="primary" pendingLabel="Saving...">Fix deployed</AdminSubmitButton>
                    </AdminActionForm>
                  )}
                  {log.status === "fixed_pending_verification" && (
                    <AdminActionForm action={resolveErrorLog}>
                      <input type="hidden" name="id" value={log.id} />
                      <AdminSubmitButton variant="primary" pendingLabel="Saving...">Resolve after 24h</AdminSubmitButton>
                    </AdminActionForm>
                  )}
                  {log.status !== "ignored" && log.status !== "resolved" && (
                    <AdminActionForm action={ignoreErrorLog}>
                      <input type="hidden" name="id" value={log.id} />
                      <AdminSubmitButton variant="secondary" pendingLabel="Saving...">Ignore</AdminSubmitButton>
                    </AdminActionForm>
                  )}
                  {log.status !== "open" && (
                    <AdminActionForm action={reopenErrorLog}>
                      <input type="hidden" name="id" value={log.id} />
                      <AdminSubmitButton variant="secondary" pendingLabel="Saving...">Reopen</AdminSubmitButton>
                    </AdminActionForm>
                  )}
                </div>,
              );
            }

            return cells;
          })}
          empty={<AdminEmptyState title="No errors logged" description="Clear filters, or wait for new errors." />}
        />
        <div className="mt-4 flex gap-3">
          {page > 1 && (
            <Link className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]" href={`/admin/errors${buildQuery({ ...carryParams, page: String(page - 1) })}`}>
              Previous
            </Link>
          )}
          {page * PAGE_SIZE < logs.data.total && (
            <Link className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]" href={`/admin/errors${buildQuery({ ...carryParams, page: String(page + 1) })}`}>
              Next
            </Link>
          )}
        </div>
      </AdminSectionCard>
    </div>
  );
}
