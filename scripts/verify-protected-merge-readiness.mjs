// Read-only Phase 14 protected-merge preflight — solo-owner + Muse protocol.
//
// Lumeo has exactly one human: Gokul, the owner and final merge authority.
// There is no second human reviewer, so this checker does NOT require (and
// must never claim) independent human approval. Instead it verifies, fail
// closed, that all of the following hold for the exact PR head:
//   1. The "Protect main" ruleset is active, non-bypassable, requires a PR,
//      squash-only merges, strict up-to-date branches, and the exact trusted
//      "Validate Lumeo PDF Workspace" status check.
//   2. The ruleset requires exactly 0 approving reviews. That is the
//      deliberate solo-owner policy, asserted explicitly: any other count
//      (including >= 1, which no second human could ever satisfy) is policy
//      drift and blocks until the protocol is changed deliberately.
//   3. Fresh CI: the trusted Validate check succeeded on the exact head SHA.
//   4. A separate Muse verifier pass recorded its verdict as a PR comment in
//      the exact format below, bound to the exact head SHA, and the LATEST
//      such verdict is PASS (a later FAIL, or a PASS for an older head,
//      blocks — verdicts cannot be cherry-picked or reused after new pushes).
//
// Required verdict comment format (extra prose around these lines is fine):
//   MUSE-VERIFIER-VERDICT: PASS
//   Head-SHA: <exact 40-character PR head SHA>
//   Muse review, not human approval
//
// HONEST LIMIT — spoofability: a verdict comment is procedural attestation,
// not cryptographic or independent proof. Muse posts through the owner's
// GitHub account, so anyone holding that account's credentials could type
// the same three lines without any review happening. This checker therefore
// proves only that a PASS verdict was recorded for the exact head and not
// superseded; it cannot prove a review occurred or that it was independent.
// The trust anchors remain Gokul's final authority and the Muse session that
// produced the verdict. The disclaimer line is mandatory so the record can
// never be misread later as human approval.
//
// This checker can block an unsafe merge decision, but it cannot approve,
// merge, deploy, or change GitHub permissions.
import { pathToFileURL } from "node:url";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const REQUIRED_CHECK = "Validate Lumeo PDF Workspace";
const MAX_PAGES = 20; // 2,000 items at per_page=100; beyond that, fail closed.

export const VERDICT_DISCLAIMER = "Muse review, not human approval";
const VERDICT_LINE = /^MUSE-VERIFIER-VERDICT:[ \t]*(PASS|FAIL)[ \t]*$/gim;
const HEAD_LINE = /^Head-SHA:[ \t]*([0-9a-f]{40})[ \t]*$/gim;

// Parse one comment body into a verdict, or null if it is not a verdict
// comment. A comment carrying the marker but malformed/ambiguous (multiple
// verdict or head lines, or missing disclaimer) is treated as FAIL so a
// garbled verdict can never be silently ignored in favour of an older PASS.
export function parseVerifierVerdict(body) {
  if (typeof body !== "string") return null;
  const verdicts = [...body.matchAll(VERDICT_LINE)];
  if (verdicts.length === 0) return null;
  const heads = [...body.matchAll(HEAD_LINE)];
  const hasDisclaimer = body
    .split(/\r?\n/)
    .some((line) => line.trim().toLowerCase() === VERDICT_DISCLAIMER.toLowerCase());
  if (verdicts.length !== 1 || heads.length !== 1 || !hasDisclaimer) {
    return { verdict: "FAIL", headSha: heads[0]?.[1]?.toLowerCase() ?? null, malformed: true };
  }
  return {
    verdict: verdicts[0][1].toUpperCase(),
    headSha: heads[0][1].toLowerCase(),
    malformed: false,
  };
}

export function assessProtectedMergeReadiness({
  pr, comments, checkRuns, ruleset, mainSha, verifierLogins,
}) {
  const blockers = [];
  const head = pr?.head?.sha;
  const requiredReview = ruleset?.rules?.find((rule) => rule.type === "pull_request")?.parameters;
  const requiredStatus = ruleset?.rules?.find((rule) => rule.type === "required_status_checks")?.parameters;
  const status = requiredStatus?.required_status_checks?.find((entry) => entry.context === REQUIRED_CHECK);

  if (pr?.state !== "open" || pr?.draft || pr?.merged) {
    blockers.push("Pull request must be open, ready for review, and unmerged.");
  }
  if (pr?.base?.ref !== "main" || !SHA_PATTERN.test(mainSha ?? "") ||
      pr?.base?.sha !== mainSha) {
    blockers.push("Pull request base must match the current protected main SHA.");
  }
  if (!SHA_PATTERN.test(head ?? "")) {
    blockers.push("Pull request head is not an exact 40-character commit SHA.");
  }
  if (pr?.mergeable === false) blockers.push("Pull request is not mergeable.");

  if (ruleset?.enforcement !== "active" ||
      !ruleset?.conditions?.ref_name?.include?.includes("~DEFAULT_BRANCH") ||
      (ruleset?.bypass_actors ?? []).length !== 0) {
    blockers.push("An active, non-bypassable default-branch ruleset is required.");
  }
  if (!requiredReview ||
      requiredReview.required_approving_review_count !== 0 ||
      !Array.isArray(requiredReview.allowed_merge_methods) ||
      requiredReview.allowed_merge_methods.length !== 1 ||
      requiredReview.allowed_merge_methods[0] !== "squash") {
    blockers.push(
      "Protected main must match the solo-owner protocol exactly: PR required, " +
      "0 required approvals (by design — no second human reviewer exists), " +
      "squash-only merges. Any other setting is policy drift; change the " +
      "protocol deliberately instead of merging around it.");
  }
  if (requiredStatus?.strict_required_status_checks_policy !== true ||
      !status || !Number.isSafeInteger(status.integration_id)) {
    blockers.push("Protected main must enforce the exact required Workspace check with a trusted integration, strict (up-to-date branch) policy on.");
  }
  const passed = (checkRuns ?? []).some((run) =>
    run.name === REQUIRED_CHECK &&
    run.status === "completed" &&
    run.conclusion === "success" &&
    run.head_sha === head &&
    run.app?.id === status?.integration_id
  );
  if (!passed) blockers.push("The exact current PR head has no successful trusted Workspace release check (fresh CI on this head is required).");

  // Muse verifier verdict evidence. Only comments from an allowlisted human
  // account count (in practice the owner's account, through which Muse
  // posts); bot comments never count. Comments without a parseable
  // created_at are ignored as evidence — ordering must be provable because
  // only the latest verdict counts.
  const allowlist = new Set(
    (verifierLogins ?? []).map((login) => String(login).trim().toLowerCase()).filter(Boolean));
  let latestVerdict = null;
  if (allowlist.size === 0) {
    blockers.push("No verifier login allowlist configured; verdict evidence cannot be attributed. Fail closed.");
  } else {
    const verdicts = [];
    for (const comment of comments ?? []) {
      const login = comment?.user?.login?.toLowerCase();
      if (!login || !allowlist.has(login)) continue;
      if (comment.user?.type !== "User" || login.endsWith("[bot]")) continue;
      const createdAt = Date.parse(comment.created_at ?? "");
      if (!Number.isFinite(createdAt)) continue;
      const parsed = parseVerifierVerdict(comment.body);
      if (!parsed) continue;
      verdicts.push({ ...parsed, author: login, createdAt, id: comment.id ?? 0 });
    }
    verdicts.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
    latestVerdict = verdicts.at(-1) ?? null;
    if (!latestVerdict) {
      blockers.push(
        "No Muse verifier verdict recorded. A separate verifier pass must comment " +
        "'MUSE-VERIFIER-VERDICT: PASS', 'Head-SHA: <exact head>' and " +
        `'${VERDICT_DISCLAIMER}' on this PR.`);
    } else if (latestVerdict.verdict !== "PASS") {
      blockers.push(
        `Latest Muse verifier verdict is ${latestVerdict.malformed ? "malformed (treated as FAIL)" : "FAIL"} ` +
        `by ${latestVerdict.author}; merging is blocked until a later PASS verdict supersedes it.`);
    } else if (latestVerdict.headSha !== (head ?? "").toLowerCase()) {
      blockers.push(
        `Latest Muse verifier PASS is for stale head ${latestVerdict.headSha}, not the ` +
        `current head ${head}. New pushes invalidate prior verdicts; re-verify the exact head.`);
    }
  }

  return {
    safe: blockers.length === 0,
    blockers,
    head: SHA_PATTERN.test(head ?? "") ? head : null,
    verdict: latestVerdict
      ? { verdict: latestVerdict.verdict, headSha: latestVerdict.headSha, author: latestVerdict.author }
      : null,
  };
}

async function fetchGitHubJson(url, token) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub read-only preflight failed (HTTP ${response.status})`);
  return response.json();
}

// Fetch every page of an array endpoint. Incomplete history must never be
// treated as authoritative, so exceeding the page cap fails closed instead
// of evaluating a partial list.
async function fetchAllPages(url, token) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const separator = url.includes("?") ? "&" : "?";
    const batch = await fetchGitHubJson(`${url}${separator}per_page=100&page=${page}`, token);
    if (!Array.isArray(batch)) throw new Error("Unexpected GitHub list response; fail closed.");
    items.push(...batch);
    if (batch.length < 100) return items;
  }
  throw new Error(`More than ${MAX_PAGES * 100} items; paginate further before evaluating. Fail closed.`);
}

async function fetchAllCheckRuns(api, sha, token) {
  const runs = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await fetchGitHubJson(
      `${api}/commits/${sha}/check-runs?per_page=100&page=${page}`, token);
    if (!Array.isArray(batch?.check_runs)) throw new Error("Unexpected check-runs response; fail closed.");
    runs.push(...batch.check_runs);
    if (runs.length >= (batch.total_count ?? runs.length)) return runs;
    if (batch.check_runs.length === 0) break;
  }
  throw new Error("Required check history incomplete; fail closed.");
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY ?? "gokulggovardhan/lumeo";
  const prNumber = Number(process.env.LUMEO_PR_NUMBER);
  const token = process.env.GITHUB_TOKEN;
  if (!/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(repo) ||
      !Number.isSafeInteger(prNumber) || prNumber <= 0 || !token) {
    throw new Error("Set GITHUB_REPOSITORY, LUMEO_PR_NUMBER and read-only GITHUB_TOKEN for Phase 14 preflight.");
  }
  // Verdict comments are posted through the owner's account by default;
  // override with a comma-separated LUMEO_VERIFIER_LOGINS if that changes.
  const verifierLogins = (process.env.LUMEO_VERIFIER_LOGINS ?? repo.split("/")[0])
    .split(",").map((login) => login.trim()).filter(Boolean);
  const api = `https://api.github.com/repos/${repo}`;
  const [pr, mainBranch, comments, rulesets] = await Promise.all([
    fetchGitHubJson(`${api}/pulls/${prNumber}`, token),
    fetchGitHubJson(`${api}/branches/main`, token),
    fetchAllPages(`${api}/issues/${prNumber}/comments`, token),
    fetchAllPages(`${api}/rulesets?includes_parents=true`, token),
  ]);
  if (!SHA_PATTERN.test(pr.head?.sha ?? "")) throw new Error("PR head SHA is invalid.");
  const policy = rulesets.find((entry) =>
    entry.name === "Protect main" && entry.enforcement === "active");
  if (!policy) throw new Error("Active Protect main ruleset not found.");
  const ruleset = await fetchGitHubJson(`${api}/rulesets/${policy.id}`, token);
  const checkRuns = await fetchAllCheckRuns(api, pr.head.sha, token);
  const result = assessProtectedMergeReadiness({
    pr, mainSha: mainBranch.commit.sha, comments, checkRuns, ruleset, verifierLogins,
  });
  if (!result.safe) {
    for (const reason of result.blockers) console.error(`BLOCKED: ${reason}`);
    throw new Error("Phase 14 protected merge preflight failed. No merge was attempted.");
  }
  console.log(
    `READY: PR #${prNumber} exact head ${result.head} — ruleset solo-owner policy ` +
    `(0 required approvals by design, squash-only, strict trusted Validate green) ` +
    `and latest Muse verifier verdict PASS for this head. ` +
    `${VERDICT_DISCLAIMER}; Gokul is the final merge authority.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Protected merge preflight failed.");
    process.exitCode = 1;
  });
}
