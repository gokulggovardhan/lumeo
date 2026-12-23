// Overview 7-day visitors chart (Admin D): one question — are verified
// visitors rising or falling this week? Plain SVG bars from the existing
// verified daily aggregate, axis from zero, direct value labels, text
// summary for screen readers. No chart library, no manufactured data:
// days the aggregate does not return are shown as gaps, never as zeros
// invented by the UI (the caller passes only real daily rows).
export type OverviewTrendPoint = {
  date: string;
  uniqueVisitors: number;
  toolOpens: number;
};

function shortDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

export function OverviewTrendChart({ points }: { points: OverviewTrendPoint[] }) {
  const max = Math.max(1, ...points.map((point) => point.uniqueVisitors));
  const summary = points
    .map(
      (point) =>
        `${shortDate(point.date)}: ${point.uniqueVisitors} visitors, ${point.toolOpens} tool opens`,
    )
    .join("; ");

  return (
    <figure className="rounded-2xl border border-[var(--border-hairline)] bg-white p-5 shadow-[var(--shadow-sm)] sm:p-6">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--text-primary)]">
          Verified visitors, last 7 days
        </span>
        <span className="text-xs text-[var(--text-muted)]">
          IST calendar days · real audience only
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={`Bar chart. ${summary}`}
        className="mt-5 flex h-36 items-end gap-2 sm:gap-3"
      >
        {points.map((point) => (
          <div
            key={point.date}
            className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2"
          >
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] [font-variant-numeric:tabular-nums]">
              {point.uniqueVisitors}
            </span>
            <div
              className="w-full max-w-10 rounded-t-md bg-[var(--lumeo-seal-500)]"
              style={{
                height: `${Math.max(3, (point.uniqueVisitors / max) * 96)}px`,
              }}
            />
            <span className="text-[10px] font-medium text-[var(--text-subtle)]">
              {shortDate(point.date)}
            </span>
          </div>
        ))}
      </div>
      <p className="sr-only">{summary}</p>
    </figure>
  );
}
