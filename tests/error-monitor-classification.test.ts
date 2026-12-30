import assert from "node:assert/strict";
import test from "node:test";
import { isNonActionableGlobalClientError } from "../lib/errors/classification.ts";

test("React #412 connection-closed transport teardown is excluded from application error incidents", () => {
  assert.equal(
    isNonActionableGlobalClientError(
      "Minified React error #412; visit https://react.dev/errors/412 for the full message or use the non-minified dev environment for full errors and additional helpful warnings.",
    ),
    true,
  );
});

test("other React, dynamic-import and application errors remain reportable", () => {
  for (const message of [
    "Minified React error #418; visit https://react.dev/errors/418",
    "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/example.js",
    "TypeError: Cannot read properties of undefined",
    "Connection closed.",
  ]) {
    assert.equal(isNonActionableGlobalClientError(message), false, message);
  }
});

import { isStaleChunkLoadError } from "../lib/errors/classification.ts";

test("stale-deploy chunk failures are classified for recovery, not incidents", () => {
  for (const message of [
    "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/WhLawVT5.js",
    "ChunkLoadError: Loading chunk 42 failed",
    "Importing a module script failed.",
    "TypeError: Failed to resolve module specifier '/_next/static/media/pdf.worker.mjs'",
  ]) assert.equal(isStaleChunkLoadError(message), true, message);
  for (const message of ["TypeError: Cannot read properties of undefined", "PDF tool render failure"])
    assert.equal(isStaleChunkLoadError(message), false, message);
});
