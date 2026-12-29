"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VerifiedLiveTrafficData } from "@/lib/admin/live-analytics-types";
import { formatLocationLabel } from "@/lib/analytics/location-names";

// Compact Real Hits card (owner direction 2026-12-28): one card, short
// labels, mini chart, recent hits as page, time and place only. Data and
// privacy rules unchanged: Real Audience page views only, no IP or
// visitor/session identifier shown, unavailable never reads as zero.
// Poll diet unchanged: 60s, visible tab only, manual Refresh.
const REFRESH_INTERVAL_MS = 60_000;

function formatTime(value: string | null) {
  if (!value) return "None yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date) + " IST"
  );
}

function shortTime(value: string) {
  return formatTime(value).replace(" IST", "");
}

function locationLabel(hit: VerifiedLiveTrafficData["recentHits"][number]) {
  const region = hit.regionCode ?? hit.region;
  if (!hit.city || !region || !hit.countryCode) return "Unknown Location";
  return formatLocationLabel(hit.city, region, hit.countryCode);
}

function pageLabel(path: string | null) {
  return path?.trim() || "/";
}

export function LiveTrafficPanel({
  initialData,
  initialError,
}: {
  initialData: VerifiedLiveTrafficData | null;
  initialError: string | null;
}) {
  const [data, setData] = useState(initialData);
  const [error, setError] = useState(initialError);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(Boolean(initialError && initialData));
  const inFlightRef = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setRefreshing(true);
    try {
      const response = await fetch("/admin/analytics/live", {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Live analytics returned HTTP ${response.status}.`);
      }
      const payload = (await response.json()) as {
        data?: VerifiedLiveTrafficData | null;
        error?: string | null;
      };
      if (!payload.data) {
        throw new Error(payload.error || "Live analytics are unavailable.");
      }
      setData(payload.data);
      setError(null);
      setStale(false);
    } catch {
      setError(
        data
          ? "Refresh failed. Showing the last verified snapshot."
          : "Live hits are unavailable.",
      );
      setStale(Boolean(data));
    } finally {
      inFlightRef.current = false;
      setRefreshing(false);
    }
  }, [data]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const maxMinuteHits = useMemo(
    () =>
      Math.max(
        1,
        ...(data?.minuteBuckets.map((bucket) => bucket.pageViews) ?? [1]),
      ),
    [data],
  );

  const stats = data
    ? [
        { label: "Hits · 60 sec", value: data.summary.pageViewsLastMinute },
        {
          label: "Hits · 5 min",
          value: data.summary.pageViewsLastFiveMinutes,
        },
        {
          label: "Visitors · 5 min",
          value: data.summary.activeVisitorsLastFiveMinutes,
        },
        {
          label: "Sessions · 5 min",
          value: data.summary.activeSessionsLastFiveMinutes,
        },
      ]
    : [];

  return (
    <section
      aria-label="Real Hits, live traffic"
      className="rounded-2xl border border-[var(--border-hairline)] bg-white shadow-[var(--shadow-sm)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${data && !stale ? "bg-[var(--lumeo-seal-400)]" : "bg-[var(--lumeo-gold-400)]"}`}
            />
            Real Hits · Live
          </h2>
          <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
            {data
              ? `Live · updated ${formatTime(data.asOf)}${stale ? " · stale" : ""} · auto-refresh 60 sec`
              : "Live · Unavailable"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-3 text-sm font-semibold text-[var(--text-secondary)] hover:border-[var(--border-premium)] hover:text-[var(--text-primary)] disabled:cursor-wait disabled:opacity-60"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <div aria-busy={refreshing} className="px-5 py-4 sm:px-6">
        {error ? (
          <p
            role="status"
            className="mb-4 rounded-xl border border-[rgba(216,109,109,0.32)] bg-[rgba(216,109,109,0.08)] px-4 py-3 text-sm text-[var(--text-secondary)]"
          >
            {error}
            {stale && data ? (
              <span className="ml-1">
                Last verified snapshot: {formatTime(data.asOf)}.
              </span>
            ) : null}
          </p>
        ) : null}

        {data ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[rgba(var(--lumeo-paper-rgb),0.02)] px-4 py-3"
                >
                  <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-subtle)]">
                    {stat.label}
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[var(--text-primary)] [font-variant-numeric:tabular-nums]">
                    {stat.value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-subtle)]">
                    Last 10 minutes
                  </h3>
                  <p className="text-xs tabular-nums text-[var(--text-muted)]">
                    Last hit {formatTime(data.summary.lastPageViewAt)}
                  </p>
                </div>
                <div
                  role="img"
                  aria-label={`Hits per minute, last 10 minutes: ${data.minuteBuckets
                    .map(
                      (bucket) =>
                        `${shortTime(bucket.minute)} ${bucket.pageViews}`,
                    )
                    .join(", ")}`}
                  className="mt-3 flex h-16 items-end gap-1.5"
                >
                  {data.minuteBuckets.map((bucket) => (
                    <div
                      key={bucket.minute}
                      title={`${shortTime(bucket.minute)} IST · ${bucket.pageViews} hits`}
                      className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch"
                    >
                      <span className="text-[10px] font-semibold tabular-nums text-[var(--text-muted)]">
                        {bucket.pageViews}
                      </span>
                      <div
                        aria-hidden="true"
                        className="w-full max-w-6 rounded-t-md bg-[var(--lumeo-gold-400)]"
                        style={{
                          height: `${Math.max(4, (bucket.pageViews / maxMinuteHits) * 72)}%`,
                        }}
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-3 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)]">
                  Place known{" "}
                  <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {data.summary.knownLocationPageViewsLastFiveMinutes}
                  </strong>{" "}
                  · unknown{" "}
                  <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {data.summary.unknownLocationPageViewsLastFiveMinutes}
                  </strong>{" "}
                  · 5 min
                </p>
              </div>

              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-subtle)]">
                  Recent hits
                </h3>
                {data.recentHits.length > 0 ? (
                  <ul className="mt-2 max-h-56 divide-y divide-[var(--border-hairline)] overflow-y-auto">
                    {data.recentHits.map((hit, index) => (
                      <li
                        key={`${hit.occurredAt}-${hit.pagePath ?? ""}-${index}`}
                        className="flex min-w-0 items-baseline gap-3 py-2 text-sm"
                      >
                        <span className="shrink-0 text-xs tabular-nums text-[var(--text-subtle)]">
                          {shortTime(hit.occurredAt)}
                        </span>
                        <span className="min-w-0 break-all font-semibold text-[var(--text-primary)]">
                          {pageLabel(hit.pagePath)}
                        </span>
                        <span className="ml-auto shrink-0 text-right text-xs text-[var(--text-muted)]">
                          {locationLabel(hit)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-2 rounded-xl border border-dashed border-[var(--border-default)] bg-[rgba(var(--lumeo-paper-rgb),0.03)] px-4 py-6 text-center">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      No hits in the last 30 minutes
                    </p>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                      Last hit {formatTime(data.summary.lastPageViewAt)}. New
                      hits appear here within 60 seconds.
                    </p>
                  </div>
                )}
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  Page · time (IST) · place only. No IP or visitor ID shown.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border-default)] bg-[rgba(var(--lumeo-paper-rgb),0.03)] px-4 py-6 text-center">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Unavailable
            </p>
            <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
              Live hits could not be verified. This is not a zero. Try
              Refresh.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
