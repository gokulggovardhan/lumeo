import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Manifest-truth guard: fails if governance drifts from LUMEO-MANIFEST.md.
// In the repo this file lives in tests/ and root resolves to the repo root.
// For the 2026-12-20 draft rehearsal, LUMEO_MANIFEST_ROOT points at a staging
// directory assembled from the proposed files (no repo files edited).
const root =
  process.env.LUMEO_MANIFEST_ROOT ??
  join(dirname(fileURLToPath(import.meta.url)), "..");

const read = (name: string) => {
  const path = join(root, name);
  assert.ok(existsSync(path), `${name} must exist at repo root`);
  return readFileSync(path, "utf8");
};

const manifest = read("LUMEO-MANIFEST.md");
const agents = read("AGENTS.md");
const claude = read("CLAUDE.md");
const readme = read("README.md");

test("manifest encodes solo-owner + Muse verifier authority, no human gate", () => {
  assert.match(manifest, /sole owner and final authority/i);
  assert.match(manifest, /separate verifier pass/i);
  assert.match(manifest, /never be described as human review/i);
  assert.match(manifest, /No human or required-review gate/i);
  assert.doesNotMatch(manifest, /required human review(er)? (is|must)/i);
  assert.doesNotMatch(manifest, /second (human )?approver (is )?required/i);
});

test("manifest excludes ChatGPT from Lumeo entirely (no pointer/handover)", () => {
  assert.match(manifest, /No ChatGPT involvement in Lumeo/i);
  assert.doesNotMatch(manifest, /ChatGPT (leads|reviews|plans|deploys|verifies)/i);
  assert.doesNotMatch(agents, /ChatGPT (leads|reviews|plans|deploys)/i);
});

test("manifest encodes zero-cost, shared quotas, deploy budget, route names only", () => {
  assert.match(manifest, /₹0 additional cost, always/);
  assert.match(manifest, /shared between Lumeo and Nexus AI/i);
  assert.match(manifest, /Maximum 4 deploys per UTC day across Lumeo \+ Nexus AI/);
  assert.match(manifest, /custom\.github-lumeo/);
  assert.match(manifest, /custom\.cloudflare-lumeo/);
  // No secret-shaped values may ever land in governance docs.
  for (const doc of [manifest, agents, claude]) {
    assert.doesNotMatch(doc, /(ghp|github_pat|sk-|AKIA)[A-Za-z0-9_-]{10,}/);
  }
});

test("manifest states on-browser-only processing without qualification", () => {
  assert.match(manifest, /no external document-processing server/i);
  assert.match(manifest, /Essential tools are anonymous/i);
  assert.doesNotMatch(manifest, /browser-first by default/i);
});

test("Merge lock is narrow; Split protection requires explicit approval", () => {
  assert.match(
    manifest,
    /Merge PDF is locked[\s\S]{0,200}bug fixes,\s+security fixes, and compatibility fixes/i,
  );
  assert.match(manifest, /Split PDF is protected after Premium v2/i);
  assert.match(manifest, /without explicit owner approval/i);
});

test("no billing/payments/pricing/ads activation; backups in existing Supabase", () => {
  assert.match(manifest, /No billing, no payments, no pricing/i);
  assert.match(manifest, /advertising are activated/i);
  assert.match(manifest, /validation-only/i);
  assert.match(manifest, /existing\s+Supabase/i);
  assert.match(manifest, /never user documents, passwords, secrets or feedback PII/i);
  assert.match(manifest, /restore stays disabled until synthetic restore/i);
});

test("CLAUDE.md is pointer + retained technical notes, never wholesale-deleted", () => {
  assert.match(claude, /LUMEO-MANIFEST\.md/);
  // Retained graphify technical content (mapping in the patch plan).
  assert.match(claude, /graphify-out\//);
  assert.match(claude, /graspologic/i);
  assert.match(claude, /requirements-graphify\.txt/);
  // Retained machine-generated Next.js block, verbatim markers.
  assert.match(claude, /BEGIN:nextjs-agent-rules/);
  assert.match(claude, /END:nextjs-agent-rules/);
});

test("AGENTS.md is a thin pointer; README links the manifest", () => {
  assert.match(agents, /LUMEO-MANIFEST\.md/);
  assert.match(agents, /manifest wins/i);
  assert.ok(agents.length < manifest.length / 2, "AGENTS.md must stay a pointer");
  assert.match(readme, /LUMEO-MANIFEST\.md/);
});
