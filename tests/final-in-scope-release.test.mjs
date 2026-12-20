import assert from "node:assert/strict";
import test from "node:test";
import {
  parseLedgerPhases, evaluateFinalInScopeRelease, PHASE_PR_MAP,
} from "../scripts/verify-final-in-scope-release.mjs";

const SHA = "a".repeat(40);
// Phase 13 delivered by successor #742; phase 14 number filled in once the
// successor PR exists (999 stands in for it here).
const TEST_MAP = { 7: 712, 8: 713, 9: 714, 10: 715, 11: 716, 12: 717, 13: 742, 14: 999, 15: 720 };

function fixture() {
  const states = new Map(Array.from({ length: 16 }, (_, p) => [p, "COMPLETED"]));
  states.set(16, "IN PROGRESS");
  return {
    expectedSha: SHA, mainSha: SHA,
    phaseStates: states,
    phasePrMap: TEST_MAP,
    phasePulls: new Map(Object.entries(TEST_MAP).map(([phase, number]) =>
      [Number(phase), { number, merged: true, merge_commit_sha: "b".repeat(40) }])),
    checks: [
      { name: "Validate Lumeo PDF Workspace", head_sha: SHA, status: "completed", conclusion: "success" },
      { name: "Certify exact lumeo.in Workspace production", head_sha: SHA, status: "completed", conclusion: "success" },
    ],
    production: { commit: SHA, environment: "production" },
    finalProduction: { commit: SHA, environment: "production" },
    productionCacheControl: "private, no-store",
    finalProductionCacheControl: "private, no-store",
    deployment: { id: "known", versions: [{ version_id: "example", percentage: 100 }] },
  };
}

test("Phase 16 parses ledger statuses and flags conflicting duplicate rows", () => {
  const body = "| 0 | Baseline | COMPLETED | evidence |\n| 7 | Native | IN PROGRESS | review pending |";
  const states = parseLedgerPhases(body);
  assert.equal(states.get(0), "COMPLETED");
  assert.equal(states.get(7), "IN PROGRESS");
  assert.equal(states.size, 2);

  const conflict = parseLedgerPhases(
    "| 3 | X | COMPLETED | a |\n| 3 | X | IN PROGRESS | b |");
  assert.equal(conflict.get(3), "CONFLICT");
  const f = fixture();
  f.phaseStates.set(3, conflict.get(3));
  assert.equal(evaluateFinalInScopeRelease(f).pass, false);
});

test("Phase 16 passes only complete exact-main, live and 100% Cloudflare evidence", () => {
  assert.deepEqual(evaluateFinalInScopeRelease(fixture()), { pass: true, blocked: [] });
});

test("Phase 16 map records phase 13 successor #742 and phase 14 successor #744, fails closed when unrecorded", () => {
  assert.equal(PHASE_PR_MAP[13], 742);
  assert.equal(PHASE_PR_MAP[14], 744);
  // An unrecorded phase 14 in a supplied map must block, never guess.
  const f = fixture();
  f.phasePrMap = { ...TEST_MAP, 14: null };
  const result = evaluateFinalInScopeRelease(f);
  assert.equal(result.pass, false);
  assert.match(result.blocked.join(" "), /Phase 14 PR number is not recorded yet/);
  // The closed-unmerged original phase 13 PR #718 does not satisfy phase 13.
  const g = fixture();
  g.phasePulls.get(13).number = 718;
  assert.equal(evaluateFinalInScopeRelease(g).pass, false);
});

test("Phase 16 wording never claims independent certification", () => {
  const f = fixture();
  f.phaseStates.set(9, "IMPLEMENTATION STAGED");
  const result = evaluateFinalInScopeRelease(f);
  assert.equal(result.pass, false);
  const text = result.blocked.join(" ");
  assert.match(text, /not recorded COMPLETED in the authoritative ledger/);
  assert.doesNotMatch(text, /independently release-certified/);
});

test("Phase 16 blocks any incomplete predecessor, unmerged PR or stale main", () => {
  const tests = [
    f => f.phaseStates.set(9, "IMPLEMENTATION STAGED"),
    f => f.phaseStates.set(16, "NOT STARTED"),
    f => f.phasePulls.get(8).merged = false,
    f => f.phasePulls.get(14).merge_commit_sha = "",
    f => f.mainSha = "c".repeat(40),
    f => f.checks[0].conclusion = "failure",
    f => f.checks[1].head_sha = "c".repeat(40),
  ];
  for (const change of tests) {
    const f = fixture();
    change(f);
    assert.equal(evaluateFinalInScopeRelease(f).pass, false);
  }
});

test("Phase 16 fails if production drifts, cache is unsafe or rollout is partial", () => {
  const tests = [
    f => f.production.commit = "c".repeat(40),
    f => f.finalProduction.commit = "c".repeat(40),
    f => f.productionCacheControl = "public, max-age=3600",
    f => f.finalProductionCacheControl = "public, max-age=3600",
    f => f.deployment.versions[0].percentage = 90,
    f => f.deployment.versions.push({ version_id: "other", percentage: 10 }),
    f => delete f.deployment.versions[0].version_id,
  ];
  for (const change of tests) {
    const f = fixture();
    change(f);
    assert.equal(evaluateFinalInScopeRelease(f).pass, false);
  }
});
