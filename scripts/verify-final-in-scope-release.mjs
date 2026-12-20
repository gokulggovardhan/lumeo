// Phase 16 final in-scope release evidence guard. READ ONLY.
//
// Solo-owner + Muse protocol: Gokul is the only human and the final
// authority; Muse acts as reviewer via a separate verifier pass. Nothing
// here is independent human certification, and the wording below never
// claims it is. This guard only checks that the recorded evidence is
// complete and consistent, fail closed:
//   - the authoritative ledger (issue #698) records phases 0-15 COMPLETED
//     and phase 16 IN PROGRESS or COMPLETED (owner-recorded states);
//   - each phase PR in PHASE_PR_MAP was actually merged with a merge commit;
//   - the exact expected main SHA has successful Validate + production
//     certification checks;
//   - live production build-info reports that exact SHA twice in a row
//     (stability), with no-store caching on both reads;
//   - Cloudflare lumeo-app shows a single 100% traffic deployment.
// It does not merge, approve, deploy, change policy, mark phases complete,
// or store credentials or private PDF content.
import { pathToFileURL } from "node:url";

const VALID_SHA = /^[0-9a-f]{40}$/i;
const MAX_PAGES = 20; // 2,000 check runs at per_page=100; beyond that, fail closed.

// Phase -> PR that delivered it. Phase 13 was delivered by successor PR #742
// (original #718 closed unmerged). Phase 14 is delivered by the successor PR
// that carries this file together with the Phase 14 preflight; its number
// only exists once that PR is opened, so it starts null and this guard
// FAILS CLOSED until a follow-up commit on that PR records the real number
// (which also forces fresh CI + a fresh exact-head verifier verdict).
export const PHASE_PR_MAP = Object.freeze({
  7: 712,
  8: 713,
  9: 714,
  10: 715,
  11: 716,
  12: 717,
  13: 742,
  14: null,
  15: 720,
});

export function parseLedgerPhases(body) {
  const states = new Map();
  for (const line of (body ?? "").split(/\r?\n/)) {
    const match = line.match(/^\|\s*(\d+)\s*\|[^|]+\|\s*([^|]+)\|/);
    if (!match) continue;
    const phase = Number(match[1]);
    const state = match[2].trim();
    // Duplicate rows for one phase with different states are ambiguous
    // evidence; record a conflict so evaluation blocks instead of letting
    // whichever row happens to be last win silently.
    if (states.has(phase) && states.get(phase) !== state) {
      states.set(phase, "CONFLICT");
    } else {
      states.set(phase, state);
    }
  }
  return states;
}

export function evaluateFinalInScopeRelease({
  expectedSha, mainSha, production, finalProduction,
  deployment, phaseStates, phasePulls, checks,
  productionCacheControl, finalProductionCacheControl,
  phasePrMap = PHASE_PR_MAP,
}) {
  const blocked = [];
  if (!VALID_SHA.test(expectedSha ?? "") || mainSha !== expectedSha) {
    blocked.push("Expected release SHA must equal exact protected main.");
  }
  for (let phase = 0; phase <= 15; phase++) {
    if (phaseStates?.get(phase) !== "COMPLETED") {
      blocked.push(
        `Phase ${phase} is not recorded COMPLETED in the authoritative ledger ` +
        `(found: ${phaseStates?.get(phase) ?? "missing"}). Ledger states are ` +
        `owner-recorded under the solo-owner + Muse verifier protocol, not ` +
        `independent certification.`);
    }
  }
  if (!["IN PROGRESS", "COMPLETED"].includes(phaseStates?.get(16))) {
    blocked.push("Phase 16 final verification has not been entered in the release ledger.");
  }
  for (const [phase, number] of Object.entries(phasePrMap)) {
    if (!Number.isSafeInteger(number) || number <= 0) {
      blocked.push(
        `Phase ${phase} PR number is not recorded yet (successor PR number ` +
        `must be filled into PHASE_PR_MAP before final release). Fail closed.`);
      continue;
    }
    const pr = phasePulls?.get(Number(phase));
    if (pr?.number !== number || pr?.merged !== true ||
        !VALID_SHA.test(pr?.merge_commit_sha ?? "")) {
      blocked.push(`Phase ${phase} PR #${number} lacks an actual protected merge commit.`);
    }
  }
  for (const checkName of [
    "Validate Lumeo PDF Workspace",
    "Certify exact lumeo.in Workspace production",
  ]) {
    if (!(checks ?? []).some(c =>
      c.name === checkName && c.head_sha === expectedSha &&
      c.status === "completed" && c.conclusion === "success"
    )) blocked.push(`Missing successful exact-main-SHA check: ${checkName}.`);
  }
  if (!production || production.commit !== expectedSha ||
      production.environment !== "production" ||
      !finalProduction || finalProduction.commit !== expectedSha ||
      finalProduction.environment !== "production") {
    blocked.push("Live production build identity is not stable at the expected main SHA.");
  }
  for (const [label, cacheControl] of [
    ["first", productionCacheControl],
    ["second", finalProductionCacheControl],
  ]) {
    if (!/(?:^|,)\s*no-store(?:\s|,|$)/i.test(cacheControl ?? "")) {
      blocked.push(`Production build-info (${label} read) must have no-store caching.`);
    }
  }
  const rollout = deployment?.versions ?? [];
  if (rollout.length !== 1 || Number(rollout[0]?.percentage) !== 100 ||
      !rollout[0]?.version_id || !deployment?.id) {
    blocked.push("Cloudflare lumeo-app does not show a single 100% traffic deployment.");
  }
  return { pass: blocked.length === 0, blocked };
}

async function readJson(url, bearer) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${bearer}`,
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Read-only evidence request failed (HTTP ${response.status})`);
  return response.json();
}

async function readAllCheckRuns(api, sha, token) {
  const runs = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await readJson(
      `${api}/commits/${sha}/check-runs?per_page=100&page=${page}`, token);
    if (!Array.isArray(batch?.check_runs)) {
      throw new Error("Unexpected check-runs response; fail closed.");
    }
    runs.push(...batch.check_runs);
    if (runs.length >= (batch.total_count ?? runs.length)) return runs;
    if (batch.check_runs.length === 0) break;
  }
  throw new Error("GitHub checks are incomplete; paginate further before final release verification. Fail closed.");
}

async function publicBuildInfo() {
  const response = await fetch("https://lumeo.in/api/build-info", {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Production build-info HTTP ${response.status}`);
  return { value: await response.json(), cache: response.headers.get("cache-control") ?? "" };
}

async function main() {
  const githubToken = process.env.GITHUB_TOKEN;
  const cfToken = process.env.CLOUDFLARE_API_TOKEN;
  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const expectedSha = process.env.EXPECTED_SHA;
  const repo = process.env.GITHUB_REPOSITORY ?? "gokulggovardhan/lumeo";
  if (!githubToken || !cfToken || !/^[0-9a-f]{32}$/i.test(cfAccount ?? "") ||
      !VALID_SHA.test(expectedSha ?? "") ||
      !/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(repo)) {
    throw new Error("Set authorized read-only GITHUB_TOKEN, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and exact EXPECTED_SHA.");
  }
  const api = `https://api.github.com/repos/${repo}`;
  const phaseEntries = Object.entries(PHASE_PR_MAP)
    .map(([phase, number]) => [Number(phase), number]);
  const [mainBranch, issue, checkRuns, initialBuild, cfResponse, ...pulls] = await Promise.all([
    readJson(`${api}/branches/main`, githubToken),
    readJson(`${api}/issues/698`, githubToken),
    readAllCheckRuns(api, expectedSha, githubToken),
    publicBuildInfo(),
    readJson(`https://api.cloudflare.com/client/v4/accounts/${cfAccount}/workers/scripts/lumeo-app/deployments?per_page=1`, cfToken),
    // Phases whose PR number is not recorded yet are not fetched; evaluation
    // blocks on them explicitly instead of guessing a PR.
    ...phaseEntries
      .filter(([, number]) => Number.isSafeInteger(number) && number > 0)
      .map(([, number]) => readJson(`${api}/pulls/${number}`, githubToken)),
  ]);
  if (!cfResponse.success) throw new Error("Cloudflare deployment metadata was not verified.");
  const finalBuild = await publicBuildInfo();
  const fetchedPhases = phaseEntries
    .filter(([, number]) => Number.isSafeInteger(number) && number > 0)
    .map(([phase]) => phase);
  const map = new Map(pulls.map((pr, i) => [fetchedPhases[i], pr]));
  const checked = evaluateFinalInScopeRelease({
    expectedSha, mainSha: mainBranch.commit.sha,
    phaseStates: parseLedgerPhases(issue.body), phasePulls: map,
    checks: checkRuns,
    production: initialBuild.value, finalProduction: finalBuild.value,
    productionCacheControl: initialBuild.cache,
    finalProductionCacheControl: finalBuild.cache,
    deployment: cfResponse.result?.deployments?.[0],
  });
  if (!checked.pass) {
    for (const reason of checked.blocked) console.error(`BLOCKED: ${reason}`);
    throw new Error("Phase 16 final release evidence check failed. Nothing was marked completed.");
  }
  console.log(
    `PASS: ledger phases 0-15 COMPLETED and phase 16 entered, exact merged main ` +
    `${expectedSha}, Validate + production certification checks green on that SHA, ` +
    `production build-info stable across two no-store reads, Cloudflare single 100% ` +
    `deployment. Evidence consistency only under the solo-owner + Muse verifier ` +
    `protocol — not independent certification; Gokul is the final authority.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "Phase 16 release validation failed.");
    process.exitCode = 1;
  });
}
