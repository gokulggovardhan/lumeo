# Agents — read the manifest first

Governance for this repository lives in [`LUMEO-MANIFEST.md`](./LUMEO-MANIFEST.md).
Read it before planning, coding, reviewing, or deploying anything here. If
this file, `CLAUDE.md`, the README, or any `docs/` file disagrees with the
manifest on governance, the manifest wins.

Hard stops (full text in the manifest — this list is a pointer, not a copy):

1. Solo owner (Gokul) is final authority; Muse reviews via a separate
   verifier pass with evidence — never human/independent approval, and no
   required human review. No ChatGPT involvement in Lumeo in any role.
2. ₹0 always, free-tier limits are hard constraints, GitHub/Cloudflare
   quotas are shared with Nexus AI, max 4 deploys/UTC day across Lumeo+Nexus (default 3+1), batched.
3. Document processing on-browser only; no external document-processing
   server. Essential tools stay anonymous.
4. Merge PDF locked (bug/security/compatibility fixes only); Split PDF
   protected after Premium v2 — no redesign/alteration without explicit
   owner approval.
5. No billing/payments/pricing/ads activation — validation only until the
   owner explicitly approves. Stored admin backups in existing Supabase (owner-approved 2026-12-26); restore only after synthetic proof.

Technical notes that are not governance (graphify usage, the generated
Next.js agent-rules block) live in [`CLAUDE.md`](./CLAUDE.md) and are
retained there. Tool availability truth is `lib/tools/catalog.ts`.
