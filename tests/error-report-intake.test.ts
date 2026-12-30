import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canonicalizeErrorIntake,
  GLOBAL_ERROR_MESSAGE,
} from "../lib/errors/intake.ts";

test("global boundary reports canonicalise to one fixed category without raw stack or route", () => {
  for (const variant of [
    { message: "ChunkLoadError: Loading chunk 123 failed", route: "/pdf/merge" },
    { message: "TypeError: entirely different raw text", route: "/pdf/split" },
  ]) {
    assert.deepEqual(
      canonicalizeErrorIntake({
        message: variant.message,
        stack: "raw stack with private detail",
        route: variant.route,
        component: "GlobalError",
        source: "error_boundary",
      }),
      {
        message: GLOBAL_ERROR_MESSAGE,
        stack: null,
        route: null,
        component: "GlobalError",
        source: "error_boundary",
      },
    );
  }
});

test("non-global boundary reports keep fixed category and route, raw stack dropped", () => {
  const fields = {
    message: "PDF tool render failure",
    stack: "stack",
    route: "/pdf/edit",
    component: "PdfToolError",
    source: "error_boundary",
  };
  assert.deepEqual(canonicalizeErrorIntake(fields), { ...fields, stack: null });
  // A caller merely naming itself GlobalError outside the boundary
  // source is not canonicalised away.
  const impostor = { ...fields, source: "client", component: "GlobalError" };
  assert.deepEqual(canonicalizeErrorIntake(impostor), impostor);
});

test("global-error client sends the fixed category, never raw message or stack", () => {
  const source = readFileSync("app/global-error.tsx", "utf8");
  assert.match(source, /message: "Global route render failure"/);
  assert.doesNotMatch(source, /error\.message|error\.stack/);
});

test("database RPC caps untrusted critical claims and preserves trusted critical", () => {
  const migration = readFileSync(
    "supabase/migrations/20261228110000_error_intake_severity_cap.sql",
    "utf8",
  );
  // Trust is decided in the RPC (direct anon-key RPC calls included),
  // not only in /api/error-report.
  assert.match(migration, /auth\.role\(\) = 'service_role'/);
  assert.match(migration, /public\.is_active_admin\(\)/);
  assert.match(
    migration,
    /when claimed_severity = 'critical' and not trusted_caller then 'high'/,
  );
  // Canonical global category + volatile-normalised fingerprint.
  assert.match(migration, /cleaned_message := 'Global route render failure'/);
  assert.match(migration, /<uuid>/);
  // Existing rows are never bulk-resolved, ignored or deleted here.
  assert.doesNotMatch(migration, /update public\.error_logs|delete from public\.error_logs/);
  // Rate limits and grants carried over unchanged.
  assert.match(migration, /actor_limit constant integer := 40/);
  assert.match(migration, /anonymous_global_limit constant integer := 200/);
  assert.match(migration, /grant execute on function public\.record_error_event/);
});

test("chunk failures and pdf-tools boundary canonicalise to fixed categories", () => {
  const chunk = canonicalizeErrorIntake({
    message: "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/old.js",
    stack: "raw", route: "/pdf/split", component: null, source: "unhandled_rejection",
  });
  assert.equal(chunk.message, "Stale app version (chunk load failure)");
  assert.equal(chunk.stack, null);
  assert.equal(chunk.route, null);
  const tools = canonicalizeErrorIntake({
    message: "raw volatile text", stack: "raw", route: "/pdf-tools",
    component: "PdfToolsError", source: "error_boundary",
  });
  assert.equal(tools.message, "PDF tools catalog render failure");
  assert.equal(tools.stack, null);
});
