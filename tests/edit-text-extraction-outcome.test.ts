import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_TEXT_EXTRACTION_ATTEMPTS,
  canRunNativeFallback,
  canStampDetectionCurrent,
  classifyExtractionFailure,
  classifyExtractionSuccess,
  extractionStageFailure,
  runTextExtractionAttempts,
  shouldRetryExtraction,
} from "../lib/pdf/edit/textExtractionOutcome.ts";

// Issue #702: extraction failure was stamped as genuine zero text, opening
// native fallback / "No editable text found" permanently for that page.
// These tests pin the tri-state contract and the bounded-retry runner
// behaviourally (attempt counts), not just by source shape.

const noSleep = async () => {};

test("completed extraction: runs are ok, genuine zero is empty", () => {
  assert.equal(classifyExtractionSuccess(3), "ok");
  assert.equal(classifyExtractionSuccess(1), "ok");
  assert.equal(classifyExtractionSuccess(0), "empty");
});

test("failure classification keeps timeout, rejected and conversion distinct", () => {
  const timeout = new Error("Page 1 took too long to extract text from.");
  timeout.name = "PageOperationTimeoutError";
  assert.equal(classifyExtractionFailure("getTextContent", timeout), "timeout");
  // Untagged copy of the same message is still a timeout.
  assert.equal(
    classifyExtractionFailure(
      "getTextContent",
      new Error("Page 2 took too long to extract text from."),
    ),
    "timeout",
  );
  assert.equal(
    classifyExtractionFailure("getPage", new Error("worker died")),
    "rejected",
  );
  assert.equal(
    classifyExtractionFailure("getTextContent", new Error("bad stream")),
    "rejected",
  );
  assert.equal(
    classifyExtractionFailure("conversion", new Error("bad item")),
    "conversion",
  );
});

test("retry bound: exactly one automatic retry, only after an error", () => {
  assert.equal(MAX_TEXT_EXTRACTION_ATTEMPTS, 2);
  assert.equal(shouldRetryExtraction("error", 1), true);
  assert.equal(shouldRetryExtraction("error", 2), false);
  assert.equal(shouldRetryExtraction("ok", 1), false);
  assert.equal(shouldRetryExtraction("empty", 1), false);
});

test("error never stamps current and never authorises native fallback", () => {
  assert.equal(canStampDetectionCurrent("ok"), true);
  assert.equal(canStampDetectionCurrent("empty"), true);
  assert.equal(canStampDetectionCurrent("error"), false);
  // #704 preserved: genuine empty still authorises fallback; ok/error do not.
  assert.equal(canRunNativeFallback("empty"), true);
  assert.equal(canRunNativeFallback("ok"), false);
  assert.equal(canRunNativeFallback("error"), false);
});

test("transient failure recovers on the one automatic retry (attempts = 2)", async () => {
  let calls = 0;
  const outcome = await runTextExtractionAttempts(
    async () => {
      calls += 1;
      if (calls === 1) {
        throw extractionStageFailure("getTextContent", new Error("hiccup"));
      }
      return [{ text: "Employee record" }];
    },
    { sleep: noSleep },
  );
  assert.equal(calls, 2);
  assert.equal(outcome.kind, "ok");
  assert.equal(outcome.attempts, 2);
});

test("persistent failure stops after exactly 2 attempts as error, never empty", async () => {
  let calls = 0;
  const outcome = await runTextExtractionAttempts(
    async () => {
      calls += 1;
      throw extractionStageFailure("getTextContent", new Error("still broken"));
    },
    { sleep: noSleep },
  );
  assert.equal(calls, 2);
  assert.equal(outcome.kind, "error");
  assert.notEqual(outcome.kind, "empty");
  if (outcome.kind === "error") {
    assert.equal(outcome.errorKind, "rejected");
    assert.equal(outcome.attempts, 2);
  }
});

test("genuine zero completes in 1 attempt as empty (no retry, fallback allowed)", async () => {
  let calls = 0;
  const outcome = await runTextExtractionAttempts(
    async () => {
      calls += 1;
      return [];
    },
    { sleep: noSleep },
  );
  assert.equal(calls, 1);
  assert.equal(outcome.kind, "empty");
  assert.equal(outcome.attempts, 1);
});

test("timeout and conversion failures keep their kind through the runner", async () => {
  const timeout = new Error("Page 1 took too long to extract text from.");
  timeout.name = "PageOperationTimeoutError";
  const timedOut = await runTextExtractionAttempts(
    async () => {
      throw extractionStageFailure("getTextContent", timeout);
    },
    { sleep: noSleep },
  );
  assert.equal(timedOut.kind, "error");
  if (timedOut.kind === "error") assert.equal(timedOut.errorKind, "timeout");

  const conversion = await runTextExtractionAttempts(
    async () => {
      throw extractionStageFailure("conversion", new Error("bad item"));
    },
    { sleep: noSleep },
  );
  assert.equal(conversion.kind, "error");
  if (conversion.kind === "error") {
    assert.equal(conversion.errorKind, "conversion");
  }
});

test("a manual retry is a fresh bounded cycle that can recover", async () => {
  let healthy = false;
  const attempt = async () => {
    if (!healthy) {
      throw extractionStageFailure("getPage", new Error("not ready"));
    }
    return [{ text: "recovered" }];
  };
  const first = await runTextExtractionAttempts(attempt, { sleep: noSleep });
  assert.equal(first.kind, "error");
  healthy = true;
  const second = await runTextExtractionAttempts(attempt, { sleep: noSleep });
  assert.equal(second.kind, "ok");
  assert.equal(second.attempts, 1);
});

test("cancelled or document-swapped cycles stamp nothing and do not retry", async () => {
  let calls = 0;
  const cancelled = await runTextExtractionAttempts(
    async () => {
      calls += 1;
      throw extractionStageFailure("getTextContent", new Error("x"));
    },
    { sleep: noSleep, isCancelled: () => calls > 0 },
  );
  assert.equal(cancelled.kind, "cancelled");
  assert.equal(calls, 1);

  calls = 0;
  const swapped = await runTextExtractionAttempts(
    async () => {
      calls += 1;
      throw extractionStageFailure("getTextContent", new Error("x"));
    },
    { sleep: noSleep, canRetry: () => false },
  );
  assert.equal(swapped.kind, "cancelled");
  assert.equal(calls, 1);
});
