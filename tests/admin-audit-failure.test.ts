import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { auditedActionState } from "../lib/admin/form-action.ts";

// Admin C1: an audit-log write failure must never be reported as silent
// success. The mutation has already committed when writeAuditLog runs, so
// the honest result is ok:false with "change is live but unrecorded — do
// not repeat" wording (persistent error banner), plus a captured server
// error so the failure lands in Errors/Overview. This is fail-visible,
// NOT atomicity: true atomicity needs the C2 trigger migration.

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const ACTION_FILES = [
  "app/admin/(protected)/tools/actions.ts",
  "app/admin/(protected)/announcements/actions.ts",
  "app/admin/(protected)/seo/actions.ts",
  "app/admin/(protected)/settings/actions.ts",
  "app/admin/(protected)/members/actions.ts",
  "app/admin/(protected)/errors/actions.ts",
  "app/admin/(protected)/inbox/actions.ts",
];

test("auditedActionState: audit success keeps the exact success message", () => {
  assert.deepEqual(auditedActionState("Tool updated.", true), {
    ok: true,
    message: "Tool updated.",
  });
});

test("auditedActionState: audit failure is ok:false, live-but-unrecorded, do not repeat", () => {
  const state = auditedActionState("Tool updated.", false);
  assert.equal(state.ok, false);
  assert.match(state.message, /^Tool updated\./);
  assert.match(state.message, /Audit log could not be recorded/);
  assert.match(state.message, /change is live but unrecorded/);
  assert.match(state.message, /do not repeat the action/);
  // Must never claim the save itself failed — it did not.
  assert.doesNotMatch(state.message, /could not be (saved|updated|deleted)/);
});

test("no admin action discards the writeAuditLog result", () => {
  for (const file of ACTION_FILES) {
    const source = read(file);
    assert.doesNotMatch(
      source,
      /^\s*await writeAuditLog\(/m,
      `${file} has a bare await writeAuditLog( discarding { ok }`,
    );
    assert.match(
      source,
      /const audit = await writeAuditLog\(/,
      `${file} must capture the audit result`,
    );
    assert.match(
      source,
      /auditedActionState\(/,
      `${file} must return auditedActionState(...) so audit failure is visible`,
    );
  }
});

test("errors lifecycle: auditStatus returns the audit result to all 5 callers", () => {
  const source = read("app/admin/(protected)/errors/actions.ts");
  assert.match(source, /return audit\.ok;/);
  const callers = source.match(/const auditOk = await auditStatus\(/g) ?? [];
  assert.equal(callers.length, 5);
  const states = source.match(/auditedActionState\("[^"]+", auditOk\)/g) ?? [];
  assert.equal(states.length, 5);
});

test("audit failure is captured to Errors/Overview without PII", () => {
  const source = read("lib/admin/audit.ts");
  assert.match(source, /captureServerError\(/);
  assert.match(source, /severity: "high"/);
  assert.match(source, /return \{ ok: false as const \};/);
  const capture = source.slice(source.indexOf("captureServerError("));
  const captureCall = capture.slice(0, capture.indexOf("});") + 3);
  // Action/entity type only — never summary, changes, or entity id.
  assert.doesNotMatch(captureCall, /summary|changes|entityId/);
});

test("success-path messages are unchanged", () => {
  const expected: Record<string, string[]> = {
    "app/admin/(protected)/tools/actions.ts": ['"Tool updated."'],
    "app/admin/(protected)/announcements/actions.ts": [
      '"Announcement saved."',
      '"Announcement deleted."',
      '"Announcement updated."',
    ],
    "app/admin/(protected)/seo/actions.ts": [
      '"SEO record saved."',
      '"SEO record deleted."',
    ],
    "app/admin/(protected)/settings/actions.ts": ['"Setting saved."'],
    "app/admin/(protected)/members/actions.ts": [
      "added as ${role}.",
      '"Administrator updated."',
    ],
    "app/admin/(protected)/errors/actions.ts": [
      '"Acknowledged."',
      '"Fix recorded; verification window started."',
      '"Resolved after verification."',
      '"Ignored."',
      '"Reopened."',
    ],
    "app/admin/(protected)/inbox/actions.ts": ['"Message deleted."'],
  };
  for (const [file, messages] of Object.entries(expected)) {
    const source = read(file);
    for (const message of messages) {
      assert.ok(source.includes(message), `${file} lost success message ${message}`);
    }
  }
});
