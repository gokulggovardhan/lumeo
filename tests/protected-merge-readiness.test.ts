import assert from "node:assert/strict";
import test from "node:test";
import {
  assessProtectedMergeReadiness,
  parseVerifierVerdict,
  VERDICT_DISCLAIMER,
} from "../scripts/verify-protected-merge-readiness.mjs";

const H = "a".repeat(40);
const MAIN = "b".repeat(40);
const OWNER = "gokulggovardhan";

function verdictComment(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    created_at: "2026-12-20T05:00:00Z",
    user: { login: OWNER, type: "User" },
    body: [
      "Verifier pass complete. Evidence: fresh CI green, diff reviewed.",
      "MUSE-VERIFIER-VERDICT: PASS",
      `Head-SHA: ${H}`,
      VERDICT_DISCLAIMER,
    ].join("\n"),
    ...overrides,
  };
}

function fixture() {
  return {
    pr: {
      state: "open", draft: false, merged: false, mergeable: true,
      head: { sha: H }, base: { ref: "main", sha: MAIN },
      user: { login: OWNER },
    },
    mainSha: MAIN,
    verifierLogins: [OWNER],
    comments: [verdictComment()],
    checkRuns: [{ name: "Validate Lumeo PDF Workspace", status: "completed",
      conclusion: "success", head_sha: H, app: { id: 15368 } }],
    ruleset: {
      enforcement: "active",
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"] } },
      bypass_actors: [],
      rules: [
        { type: "pull_request", parameters: { required_approving_review_count: 0,
          allowed_merge_methods: ["squash"] } },
        { type: "required_status_checks", parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: [{ context: "Validate Lumeo PDF Workspace",
            integration_id: 15368 }],
        } },
      ],
    },
  };
}

test("Phase 14 permits exact-head squash merge under solo-owner + Muse protocol", () => {
  const result = assessProtectedMergeReadiness(fixture());
  assert.equal(result.safe, true);
  assert.deepEqual(result.blockers, []);
  assert.equal(result.head, H);
  assert.deepEqual(result.verdict, { verdict: "PASS", headSha: H, author: OWNER });
});

test("Phase 14 blocks policy drift: >=1 required approvals can never be satisfied solo", () => {
  const f = fixture();
  f.ruleset.rules[0].parameters.required_approving_review_count = 1;
  const result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /0 required approvals \(by design/);
});

test("Phase 14 blocks when no Muse verifier verdict is recorded", () => {
  const f = fixture();
  f.comments = [];
  const result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /No Muse verifier verdict recorded/);
});

test("Phase 14 blocks stale-head PASS, later FAIL, and malformed verdicts", () => {
  // PASS bound to an older head (new push invalidates it).
  let f = fixture();
  f.comments = [verdictComment({
    body: `MUSE-VERIFIER-VERDICT: PASS\nHead-SHA: ${"c".repeat(40)}\n${VERDICT_DISCLAIMER}`,
  })];
  let result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /stale head/);

  // Earlier PASS cannot be cherry-picked over a later FAIL.
  f = fixture();
  f.comments = [
    verdictComment(),
    verdictComment({
      id: 2, created_at: "2026-12-20T06:00:00Z",
      body: `MUSE-VERIFIER-VERDICT: FAIL\nHead-SHA: ${H}\n${VERDICT_DISCLAIMER}`,
    }),
  ];
  result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /Latest Muse verifier verdict is FAIL/);

  // A later PASS supersedes an earlier FAIL (re-verification after a fix
  // that did not move the head, e.g. evidence-only correction).
  f = fixture();
  f.comments = [
    verdictComment({
      id: 1, created_at: "2026-12-20T05:00:00Z",
      body: `MUSE-VERIFIER-VERDICT: FAIL\nHead-SHA: ${H}\n${VERDICT_DISCLAIMER}`,
    }),
    verdictComment({ id: 2, created_at: "2026-12-20T06:00:00Z" }),
  ];
  assert.equal(assessProtectedMergeReadiness(f).safe, true);

  // Missing disclaimer = malformed = FAIL, never silently ignored.
  f = fixture();
  f.comments = [verdictComment({
    body: `MUSE-VERIFIER-VERDICT: PASS\nHead-SHA: ${H}`,
  })];
  result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /malformed \(treated as FAIL\)/);

  // Ambiguous double verdict in one comment = malformed FAIL.
  f = fixture();
  f.comments = [verdictComment({
    body: `MUSE-VERIFIER-VERDICT: PASS\nMUSE-VERIFIER-VERDICT: FAIL\nHead-SHA: ${H}\n${VERDICT_DISCLAIMER}`,
  })];
  assert.equal(assessProtectedMergeReadiness(f).safe, false);
});

test("Phase 14 ignores verdicts from non-allowlisted or bot authors", () => {
  for (const user of [
    { login: "someone-else", type: "User" },
    { login: "github-actions[bot]", type: "Bot" },
    { login: OWNER, type: "Bot" },
  ]) {
    const f = fixture();
    f.comments = [verdictComment({ user })];
    const result = assessProtectedMergeReadiness(f);
    assert.equal(result.safe, false, JSON.stringify(user));
    assert.match(result.blockers.join(" "), /No Muse verifier verdict recorded/);
  }
  // Empty allowlist fails closed rather than accepting anyone.
  const f = fixture();
  f.verifierLogins = [];
  const result = assessProtectedMergeReadiness(f);
  assert.equal(result.safe, false);
  assert.match(result.blockers.join(" "), /allowlist/);
});

test("Phase 14 rejects stale main base, draft, check failure and untrusted integration", () => {
  const mutations: Array<(f: ReturnType<typeof fixture>) => void> = [
    (f) => { f.pr.base.sha = "c".repeat(40); },
    (f) => { f.pr.draft = true; },
    (f) => { f.checkRuns[0].conclusion = "failure"; },
    (f) => { f.checkRuns[0].head_sha = "c".repeat(40); },
    (f) => { f.checkRuns[0].app.id = 123; },
    (f) => { Object.assign(f.ruleset, { bypass_actors: [{ actor_id: 1 }] }); },
    (f) => { f.ruleset.rules[1].parameters.strict_required_status_checks_policy = false; },
    (f) => { f.ruleset.rules[0].parameters.allowed_merge_methods = ["squash", "merge"]; },
    (f) => { f.ruleset.rules.splice(0, 1); }, // PR rule removed entirely
  ];
  for (const patch of mutations) {
    const f = fixture();
    patch(f);
    assert.equal(assessProtectedMergeReadiness(f).safe, false);
  }
});

test("parseVerifierVerdict requires marker, exact head line and disclaimer", () => {
  assert.deepEqual(
    parseVerifierVerdict(`notes\nMUSE-VERIFIER-VERDICT: PASS\nHead-SHA: ${H}\n${VERDICT_DISCLAIMER}\n`),
    { verdict: "PASS", headSha: H, malformed: false });
  assert.equal(parseVerifierVerdict("looks good to me"), null);
  assert.equal(parseVerifierVerdict(null), null);
  // Disclaimer is case-insensitive but must be its own line.
  assert.equal(
    parseVerifierVerdict(`MUSE-VERIFIER-VERDICT: PASS\nHead-SHA: ${H}\nmuse review, not human approval`)?.verdict,
    "PASS");
  assert.equal(
    parseVerifierVerdict(`MUSE-VERIFIER-VERDICT: PASS\nHead-SHA: ${H}\n(${VERDICT_DISCLAIMER})`)?.verdict,
    "FAIL");
});
