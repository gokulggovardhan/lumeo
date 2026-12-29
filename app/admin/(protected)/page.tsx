import Link from "next/link";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminMetricCard } from "@/components/admin/AdminMetricCard";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminSectionCard } from "@/components/admin/AdminSectionCard";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { OverviewTrendChart } from "@/components/admin/OverviewTrendChart";
import { requireAdmin } from "@/lib/admin/auth";
import {
  getPdfTools,
  getSiteSettings,
  getUnreadInboxCount,
} from "@/lib/admin/data";
import { getErrorLogSummary } from "@/lib/admin/errors";
import { istIsoDate } from "@/lib/admin/timezone";
import { getVerifiedTraffic } from "@/lib/admin/verified-analytics";

function settingEnabled(value: unknown) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "enabled" in value &&
      (value as { enabled?: unknown }).enabled === true,
  );
}

// Admin B1 dashboard slim (approved roadmap): Overview is attention /
// all-clear plus today's four numbers and the unread + critical counts.
// Detail lives on its own page (Analytics, Tools, Inbox, Errors, Audit,
// Health) and is linked from attention items, never duplicated here.
// Unavailable data is shown as unavailable, never as zero. Links use
// prefetch={false}: Admin pages are private/dynamic, so RSC prefetch only
// spends Supabase reads (and surfaced a WebKit access-control pageerror).
export default async function AdminPage() {
  await requireAdmin();
  const today = istIsoDate();
  const shiftIsoDate = (iso: string, days: number) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  };
  const weekStart = shiftIsoDate(today, -6);
  const [tools, analyticsToday, analyticsWeek, unreadInbox, errorSummary, settings] =
    await Promise.all([
      getPdfTools(),
      getVerifiedTraffic({ startDate: today, endDate: today }),
      // One extra aggregate read for the 7-day chart + yesterday delta.
      // No polling; B2 poll diet unchanged. Unavailable stays unavailable.
      getVerifiedTraffic({ startDate: weekStart, endDate: today }),
      getUnreadInboxCount(),
      getErrorLogSummary(),
      getSiteSettings(),
    ]);
  const weekDaily = analyticsWeek.data?.daily ?? null;
  const yesterday = shiftIsoDate(today, -1);
  const yesterdayRow = weekDaily?.find((row) => row.date === yesterday) ?? null;
  const deltaDetail = (todayValue: number, yesterdayValue: number | undefined, noun: string) => {
    if (yesterdayValue === undefined) return `${noun} today (IST).`;
    const delta = todayValue - yesterdayValue;
    if (delta === 0) return `${noun} today (IST) · same as yesterday.`;
    return `${noun} today (IST) · ${delta > 0 ? "▲" : "▼"} ${Math.abs(delta)} vs yesterday.`;
  };

  const analyticsUnavailable =
    Boolean(analyticsToday.error) || !analyticsToday.data;

  const summary = analyticsToday.data?.summary ?? null;
  const processingTotal = summary
    ? summary.processingSucceeded + summary.processingFailed
    : 0;
  const successRate =
    summary && processingTotal > 0
      ? Math.round(
          (summary.processingSucceeded / processingTotal) * 1000,
        ) / 10
      : null;
  const verifiedEvents = analyticsToday.data?.integrity.verifiedEvents ?? null;

  const maintenanceTools = tools.data.filter(
    (tool) => tool.status === "maintenance",
  );
  const maintenanceSetting = settings.data.find(
    (setting) => setting.key === "maintenance_mode",
  );
  const analyticsSetting = settings.data.find(
    (setting) => setting.key === "public_analytics_enabled",
  );
  const maintenanceMode = settingEnabled(maintenanceSetting?.value);
  const analyticsEnabled = settingEnabled(analyticsSetting?.value);

  const attention: Array<{
    title: string;
    detail: string;
    href: string;
    tone: "warning" | "danger" | "neutral";
  }> = [];

  if (maintenanceMode) {
    attention.push({
      title: "Global maintenance mode is enabled",
      detail: "Visitors see the maintenance page.",
      href: "/admin/settings",
      tone: "danger",
    });
  }
  if (!errorSummary.error && errorSummary.data.criticalOpenCount > 0) {
    attention.push({
      title: `${errorSummary.data.criticalOpenCount} critical error${errorSummary.data.criticalOpenCount === 1 ? "" : "s"} unresolved`,
      detail: "Highest severity first.",
      href: "/admin/errors?severity=critical",
      tone: "danger",
    });
  } else if (!errorSummary.error && errorSummary.data.openCount > 0) {
    attention.push({
      title: `${errorSummary.data.openCount} open error${errorSummary.data.openCount === 1 ? "" : "s"}`,
      detail: "Review open errors.",
      href: "/admin/errors",
      tone: "warning",
    });
  }
  if (unreadInbox.error) {
    attention.push({
      title: "Inbox count is unavailable",
      detail: "Not a zero. Check Inbox.",
      href: "/admin/inbox",
      tone: "warning",
    });
  } else if (unreadInbox.data > 0) {
    attention.push({
      title: `${unreadInbox.data} unread Inbox message${unreadInbox.data === 1 ? "" : "s"}`,
      detail: "Waiting for a first read.",
      href: "/admin/inbox?read=unread",
      tone: "warning",
    });
  }
  if (maintenanceTools.length > 0) {
    attention.push({
      title: `${maintenanceTools.length} tool${maintenanceTools.length === 1 ? "" : "s"} in maintenance`,
      detail: maintenanceTools
        .slice(0, 3)
        .map((tool) => tool.name)
        .join(", "),
      href: "/admin/tools",
      tone: "warning",
    });
  }
  if (analyticsUnavailable) {
    attention.push({
      title: "Analytics data is unavailable",
      detail: "Verified metrics could not be read.",
      href: "/admin/analytics",
      tone: "warning",
    });
  } else if (analyticsEnabled && verifiedEvents === 0) {
    attention.push({
      title: "Verified analytics has no events yet",
      detail: "No verified event recorded today.",
      href: "/admin/analytics",
      tone: "warning",
    });
  }
  if (tools.error || settings.error || errorSummary.error) {
    attention.push({
      title: "Operational health is degraded",
      detail: "Some Admin data is unavailable.",
      href: "/admin/health",
      tone: "warning",
    });
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        eyebrow="Admin Console"
        title="Overview"
        description="Needs attention first, then today."
      />

      <AdminSectionCard
        title="Requires attention"
      >
        {attention.length === 0 ? (
          <div className="rounded-xl border border-[rgba(var(--lumeo-seal-rgb),0.25)] bg-[rgba(var(--lumeo-seal-rgb),0.07)] p-4">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Nothing needs immediate attention</p>
          </div>
        ) : (
          <div className="space-y-2">
            {attention.map((item) => (
              <Link
                key={`${item.href}-${item.title}`}
                href={item.href}
                prefetch={false}
                className="block rounded-xl border border-[var(--border-hairline)] bg-[rgba(var(--lumeo-paper-rgb),0.025)] p-3 transition hover:border-[var(--border-premium)] hover:bg-[rgba(var(--lumeo-paper-rgb),0.04)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{item.detail}</p>
                  </div>
                  <AdminStatusBadge tone={item.tone}>{item.tone === "danger" ? "Critical" : "Review"}</AdminStatusBadge>
                </div>
              </Link>
            ))}
          </div>
        )}
      </AdminSectionCard>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">Today</p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Today (IST) · Real Audience.</p>
          </div>
          <Link href="/admin/analytics" prefetch={false} className="text-xs font-semibold text-[var(--text-accent)] hover:underline">
            Analytics →
          </Link>
        </div>
        {analyticsUnavailable || !summary ? (
          <AdminEmptyState
            title="Today is Unavailable"
            description="No zeros are shown for failed data."
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <AdminMetricCard label="Visitors" value={summary.uniqueVisitors} detail={deltaDetail(summary.uniqueVisitors, yesterdayRow?.uniqueVisitors, "Unique visitors")} />
            <AdminMetricCard label="Tool Opens" value={summary.toolOpens} detail={deltaDetail(summary.toolOpens, yesterdayRow?.toolOpens, "PDF tool workspaces opened")} tone="gold" />
            <AdminMetricCard
              label="Processing Success"
              value={successRate === null ? "N/A" : `${successRate}%`}
              detail={processingTotal > 0 ? `${processingTotal} completed today.` : "None completed today."}
              tone={successRate !== null && successRate < 90 ? "warning" : "success"}
            />
            <AdminMetricCard label="Downloads" value={summary.downloadsStarted} detail="Downloads started today." />
          </div>
        )}
      </section>

      {weekDaily && weekDaily.length > 1 ? (
        <OverviewTrendChart
          points={weekDaily.map((row) => ({
            date: row.date,
            uniqueVisitors: row.uniqueVisitors,
            toolOpens: row.toolOpens,
          }))}
        />
      ) : (
        <AdminEmptyState
          title="7-day trend Unavailable"
          description="Not enough verified days. No invented chart."
        />
      )}
    </div>
  );
}
