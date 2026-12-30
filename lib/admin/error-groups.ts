/**
 * Evidence-based grouping for the admin Errors page. Rows are grouped by
 * failure class (volatile chunk URLs / React codes normalised) so one
 * proven fix can be recorded for the whole group. A group is eligible
 * for bulk "Fix deployed" only when every row is stale (not seen for
 * 7+ days): recent errors must be investigated per row. Recording the
 * fix still starts the normal 24h recurrence-free verification window;
 * nothing is resolved or hidden here.
 */
export type ErrorGroupRow = {
  id: string | number;
  message: string;
  route: string | null;
  status: string;
  last_seen_at: string | null;
  occurrence_count: number | null;
};

export type ErrorGroup = {
  key: string;
  label: string;
  ids: (string | number)[];
  rows: number;
  occurrences: number;
  lastSeenAt: string;
  staleEligible: boolean;
};

export const STALE_GROUP_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function errorGroupKey(message: string): string {
  if (/Failed to fetch dynamically imported module|ChunkLoadError|Loading chunk|Importing a module script failed|Failed to resolve module specifier/i.test(message))
    return "stale-chunk";
  if (/Minified React error #412/.test(message)) return "react-412";
  if (/clipboard-read/.test(message)) return "clipboard-permission";
  return message.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 120);
}

const LABELS: Record<string, string> = {
  "stale-chunk": "Stale app version (chunk load failure)",
  "react-412": "React connection closed (#412)",
  "clipboard-permission": "Clipboard permission name (old browser)",
};

export function groupOpenErrors(rows: ErrorGroupRow[], now = Date.now()): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const row of rows) {
    if (row.status !== "open" && row.status !== "acknowledged") continue;
    const key = errorGroupKey(row.message);
    const group = groups.get(key) ?? {
      key, label: LABELS[key] ?? row.message, ids: [], rows: 0,
      occurrences: 0, lastSeenAt: row.last_seen_at ?? "", staleEligible: true,
    };
    group.ids.push(row.id);
    group.rows += 1;
    group.occurrences += row.occurrence_count ?? 0;
    if ((row.last_seen_at ?? "") > group.lastSeenAt) group.lastSeenAt = row.last_seen_at ?? "";
    const seen = Date.parse(row.last_seen_at ?? "");
    if (!Number.isFinite(seen) || now - seen < STALE_GROUP_MIN_AGE_MS)
      group.staleEligible = false;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}
