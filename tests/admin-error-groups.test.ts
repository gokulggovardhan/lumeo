import assert from "node:assert/strict";
import test from "node:test";
import { groupOpenErrors } from "../lib/admin/error-groups.ts";

const NOW = Date.parse("2026-12-29T00:00:00Z");
const row = (id: string, message: string, last: string, status = "open") => ({
  id, message, route: "/pdf/split", status, last_seen_at: last, occurrence_count: 1,
});

test("chunk URL variants group together and stale groups are eligible", () => {
  const groups = groupOpenErrors([
    row("1", "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/a.js", "2026-12-13T00:00:00Z"),
    row("2", "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/b.js", "2026-11-14T00:00:00Z"),
  ], NOW);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].rows, 2);
  assert.equal(groups[0].staleEligible, true);
});

test("recent or resolved rows block bulk eligibility / are excluded", () => {
  const groups = groupOpenErrors([
    row("1", "Unhandled client error", "2026-12-28T00:00:00Z"),
    row("2", "Unhandled client error", "2026-12-01T00:00:00Z", "resolved"),
  ], NOW);
  assert.equal(groups[0].rows, 1);
  assert.equal(groups[0].staleEligible, false);
});
test("null last_seen_at (real ErrorLog shape) is never stale-eligible", () => {
  const groups = groupOpenErrors([
    { id: "1", message: "Unhandled client error", route: null, status: "open", last_seen_at: null, occurrence_count: null },
  ], NOW);
  assert.equal(groups[0].staleEligible, false);
  assert.equal(groups[0].occurrences, 0);
});
