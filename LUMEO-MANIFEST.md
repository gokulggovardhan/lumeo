# Lumeo Manifest

Status: governing document for this repository. Prepared 2026-12-20,
merged 2026-12-22 from base `a99837d7` (verify the exact SHA again before
any future merge — a SHA mismatch is a hard stop, see §9).

This manifest is the single source of truth for Lumeo governance: authority,
cost, privacy architecture, protected tools, and release discipline. If any
other document in this repository conflicts with it on those topics, this
manifest wins and the conflicting document is to be corrected or marked
historical — work does not proceed on the conflicting reading. Tool
availability is the one exception: `lib/tools/catalog.ts` (`live` flags)
remains the source of truth for which tools are live, as the README states.

## 1. What Lumeo is

Lumeo (`lumeo.in`) is a browser-first PDF workspace: a calm, premium,
private document console, not a generic PDF utility grid. It is the owner's
first side-income plan and is treated with that seriousness. No income,
superiority, certification, or compliance claim may be made without evidence
(§8).

Priority order (Essential Luxury V6.0): security/privacy/document integrity,
reliability, customer satisfaction, simplicity, premium design, power,
performance, compatibility, differentiation, SEO, monetization,
sustainability, low maintenance.

## 2. Authority — solo owner, Muse verifier, no one else

- **Gokul (Govardhan) is the sole owner and final authority.** He is a solo
  developer; there is no team and no other reviewer.
- **Muse is the reviewer**, acting through a separate verifier pass with
  evidence (exact SHAs, test output, diffs), distinct from the implementing
  pass. Muse's verifier verdict must never be described as human review,
  independent human approval, or third-party sign-off — it is none of those.
- **No human or required-review gate exists or may be invented.** Branch
  protection status checks are automated checks, not human review, and must
  not be described as such. Nothing in this repo may require approval from a
  second human, because there isn't one; the gate is: implement → Muse
  verifier pass with evidence → owner authority for the owner gates in §3.
- **No ChatGPT involvement in Lumeo** — not in planning, design, coding,
  review, deployment, or verification, and no pointer, handover, or shared
  task room with it for this project. Muse takes total responsibility for
  Lumeo execution under the owner's authority. (This rule is Lumeo-specific
  and says nothing about other projects.)

## 3. Owner gates — stop and ask

Muse otherwise plans, decides, and executes without asking. Stop for the
owner only on:

1. Any cost, or anything that could cost money (§4).
2. Activating real payments, pricing, billing, subscriptions, or advertising
   (§7).
3. Any change to protected Merge/Split beyond the narrow allowances in §6.
4. Revising security or release policy, including this manifest's locked
   sections.
5. Removing or weakening an approved requirement.
6. Naming/approving external backup custody (§10).
7. A safety acknowledgement only the owner can give.

## 4. Zero cost, free-tier, shared accounts

- **₹0 additional cost, always.** If any part of a plan could cost money,
  stop and ask first. Never propose a paid upgrade as the fix for a limit.
- Free-tier limits are a hard design constraint, not just a price: estimate
  usage before acting (CI minutes, Worker/KV operations, deploys), prefer
  long cache TTLs with tag invalidation, batch merges and deploys, and avoid
  rerun/retry loops and frequent live-route checks.
- **Quotas are shared at account level.** The GitHub account
  `gokulggovardhan` and the Cloudflare account containing `lumeo-app` are
  shared between Lumeo and Nexus AI. Budget at account level: no single
  project may consume the whole quota; keep headroom for the other project
  and for real users; check shared usage before bulk operations.
- **Maximum 4 deploys per UTC day across Lumeo + Nexus AI combined**
  (owner rule, 2026-12-20), batched and spaced: default Lumeo 3 + Nexus
  reserve 1; Lumeo may use the 4th only if Nexus has none planned and the
  work is high-value/security; on a Nexus-active day the split is 2+2; an
  emergency security borrow is rebalanced the next day. The owner may
  explicitly authorise a bounded exception for one named window only
  (breathing space kept below limits; never a standing permission, and a
  status remark is not authorisation). KV puts soft caps:
  Lumeo 600 / Nexus 250 / reserve-and-users 150 of 1,000/day. Stagger heavy
  CI (Lumeo morning, Nexus later). A docs-only merge to `main` still counts
  if it triggers a deploy.
- Access routes are named only, never secret values: the zero-Allow routes
  are `custom.github-lumeo` and `custom.cloudflare-lumeo`, read-only by
  default. Write/merge/deploy happens only under the owner's explicit task
  instruction or standing V6 full-control authority. No token, key, or
  credential value may ever be written into this repository or this manifest.

## 5. Privacy architecture — on-browser processing only

- **Document processing stays on the user's device, in the browser. There is
  no external document-processing server.** This is unqualified: no upload
  for conversion, no server-side PDF/Office manipulation, no third-party
  processing API for user documents.
- Same-origin immutable runtime assets (e.g. the Office/WASM runtime under
  `/office-runtime/<release-id>/...`) contain no user documents and are not
  document processing; they are the only sanctioned delivery mechanism of
  that kind.
- Supabase is for catalog, admin auth, and first-party analytics only —
  never for storing or processing user documents. Document contents must
  not be stored in `localStorage`.
- **Essential tools are anonymous:** no account, sign-in, or payment may be
  required to use the essential tools.
- Any future backend document processing, accounts-for-tools, cloud history,
  or sync is not a qualified exception to this section; it requires explicit
  owner approval, public disclosure, and an amendment to this manifest
  *before* release (§3, §11).

## 6. Protected tools — Merge locked, Split protected

- **Merge PDF is locked.** The only permitted changes are bug fixes,
  security fixes, and compatibility fixes. No redesign, no feature
  additions, no behaviour or UX changes under any other label.
- **Split PDF is protected after Premium v2.** Do not redesign or alter it
  without explicit owner approval.
- "Locked/protected" must not be widened by interpretation (e.g. calling a
  redesign a "fix") and must not be narrowed away by other documents. When
  in doubt whether a change fits the Merge allowance, it does not — ask.

## 7. Money — validation only, nothing activated

- **No billing, no payments, no pricing, no subscriptions, and no
  advertising are activated.** Monetization work, if any, is validation-only
  (research, measurement design, inert scaffolding that cannot charge or
  serve ads) until the owner explicitly approves activation (§3).
- No price, plan, paywall, or ad placement may be presented to users as live
  before that approval. Essential tools stay anonymous and free to use (§5)
  regardless of any future monetization decision, unless the owner amends
  this manifest.

## 8. Claims discipline

- Never claim superiority over competitors, certification, compliance, or
  "best/10/10/premium-complete" status without benchmark or device evidence
  that supports the exact claim. Ambition is stated as ambition.
- Status reports distinguish proven, not-tested, and owner-verdict-pending.
  Passing tests is not owner acceptance; a push is not a deploy. Production
  claims require the new version proven live at 100%.

## 9. Anti-loop execution discipline

- Zero-issue target, one bounded change at a time, root cause first.
- Every defect gets a ledger entry and a regression test; a fix without a
  regression test is incomplete.
- Two failures on the same approach: stop and re-diagnose; no false closure
  by retry, and no rerun loops against CI or production.
- Hard stop on production/main SHA mismatch: if the SHA you prepared against
  is not the SHA you are about to merge or deploy, stop and re-verify.
- Preserve qualified/locked work; do not spoil existing developments while
  building new ones, and do not repeat a defect already shown in evidence.
- Superseded process documents (old phase plans, graphify workflow notes,
  historical specs under `docs/specs/`, the deprecated `docs/ROADMAP.md`)
  are historical record, not governing process. Graphify is an optional
  codebase-aid with technical notes in `CLAUDE.md`; it is not a release
  gate and its refresh automation does not govern merges.

## 10. Backup custody

- Owner approved 2026-12-26: stored admin backups live in the **existing
  Supabase** project at ₹0 (admin-managed catalog/announcements/SEO/settings
  only; never user documents, passwords, secrets or feedback PII), with
  daily automatic backup, retention 7 daily + 12 monthly, manual backups
  kept until owner deletion, checksum + audit on every store/download/
  delete/preview. Actual restore stays disabled until synthetic restore
  proof passes, then requires preview, type-RESTORE confirmation and a
  safety snapshot first. The local repo bundle with a passed restore drill
  remains the code backup standard. No other external backup service is
  approved.

## 11. Amending this manifest

- Locked sections (§2–§7, §10) change only with explicit owner approval,
  in a dedicated PR that states what rule changes and why.
- `CLAUDE.md` and `AGENTS.md` are pointers to this manifest plus retained
  technical notes; they must not restate governance in a way that can drift.
  If they ever disagree with this manifest, this manifest wins.
- The manifest-truth test (`tests/manifest-truth.test.ts`) guards the rules
  above against silent drift; weakening a guarded phrase requires the same
  owner approval as amending the rule itself.
