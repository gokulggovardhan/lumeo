import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Execute the actual listener registration with useEffect/capture spies. No
// browser, production document, server or telemetry endpoint is involved.
test("global error listeners never forward document text, exception stacks or rejection objects", async () => {
  const source = readFileSync("components/errors/ErrorMonitor.tsx", "utf8");
  const captures: unknown[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  let cleanup: (() => void) | undefined;
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
  }).outputText
    .replace(
      /import \{ useEffect, useState \} from "react";/,
      "const useEffect = effect; const useState = (value) => [value, () => {}];",
    )
    .replace(/import \{ captureClientError \} from "@\/lib\/errors\/client";/, "const captureClientError = capture;")
    .replace(
      /import \{[\s\S]*?\} from "@\/lib\/errors\/classification";/,
      [
        "const isNonActionableGlobalClientError = () => false;",
        "const isStaleChunkLoadError = (message) => /dynamically imported module/.test(message);",
        'const STALE_CHUNK_MESSAGE = "Stale deployment chunk failed to load";',
      ].join("\n"),
    )
    .replace("export function ErrorMonitor", "function ErrorMonitor");
  assert.doesNotMatch(code, /^\s*import\s/m, "test harness must stub every ErrorMonitor import");
  const execute = new Function(
    "window",
    "effect",
    "capture",
    "React",
    `${code}; ErrorMonitor();`,
  );
  execute({
    addEventListener: (name: string, fn: (event: unknown) => void) => listeners.set(name, fn),
    removeEventListener: (name: string) => listeners.delete(name),
  }, (effect: () => () => void) => { cleanup = effect(); }, (input: unknown) => { captures.push(input); },
  { createElement: () => null });
  const error = new Error("PRIVATE_DOCUMENT_SENTINEL.pdf secret sentence");
  listeners.get("error")!({ message: error.message, error });
  listeners.get("unhandledrejection")!({ reason: error });
  listeners.get("unhandledrejection")!({ reason: { privateDocument: "PRIVATE_DOCUMENT_SENTINEL" } });
  // Stale-deploy chunk failure: one fixed category, never the raw chunk URL,
  // and no automatic reload (the prompt is user-triggered only).
  listeners.get("error")!({
    message: "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/old.js",
    error: new Error("Failed to fetch dynamically imported module"),
  });
  listeners.get("error")!({
    message: "Failed to fetch dynamically imported module: https://lumeo.in/_next/static/chunks/old.js",
    error: new Error("Failed to fetch dynamically imported module"),
  });
  assert.equal(captures.length, 4);
  assert.doesNotMatch(JSON.stringify(captures), /PRIVATE_DOCUMENT|secret sentence|stack|old\.js/);
  assert.deepEqual(captures[0], { message: "Unhandled client error", source: "client", severity: "medium" });
  assert.deepEqual(captures[3], {
    message: "Stale deployment chunk failed to load",
    component: "ErrorMonitor",
    source: "client",
    severity: "medium",
  });
  cleanup!();
  assert.equal(listeners.size, 0);
});
