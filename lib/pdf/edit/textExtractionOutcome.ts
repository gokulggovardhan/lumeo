// lib/pdf/edit/textExtractionOutcome.ts
//
// Issue #702: a PDF.js text-extraction FAILURE must never be stamped as a
// genuine zero-run result. This pure module owns the tri-state contract so
// it is unit-testable without the Edit PDF component, pdfjs-dist, or a DOM:
//
//   ok    -- extraction completed, at least one run
//   empty -- extraction completed, genuinely zero runs (only this state
//            authorises the native-only fallback preserved from #704)
//   error -- extraction did NOT complete; it is the absence of a result,
//            never evidence that the page has no text
//
// The bounded runner below is the anti-loop bound in code: exactly one
// automatic retry per cycle, then it stops. A manual Retry click starts a
// fresh bounded cycle; nothing here re-arms itself.

export type TextExtractionStatus = "ok" | "empty" | "error";

export type TextExtractionErrorKind = "timeout" | "rejected" | "conversion";

export type TextExtractionStage = "getPage" | "getTextContent" | "conversion";

export type TextExtractionOutcome<Run> =
  | { kind: "ok"; runs: readonly Run[]; attempts: number }
  | { kind: "empty"; runs: readonly Run[]; attempts: number }
  | {
      kind: "error";
      errorKind: TextExtractionErrorKind;
      attempts: number;
      error: unknown;
    }
  | { kind: "cancelled"; attempts: number };

export const MAX_TEXT_EXTRACTION_ATTEMPTS = 2;
export const TEXT_EXTRACTION_RETRY_DELAY_MS = 250;

export function classifyExtractionSuccess(runCount: number): "ok" | "empty" {
  return runCount > 0 ? "ok" : "empty";
}

function isTimeoutError(error: unknown): boolean {
  if (error !== null && typeof error === "object") {
    const name = (error as { name?: unknown }).name;
    if (name === "PageOperationTimeoutError") return true;
    const message = (error as { message?: unknown }).message;
    // Message fallback only: lib/pdf/pdfjs.ts tags its timeout errors, but
    // an untagged copy of the same message is still a timeout, not a
    // generic rejection.
    if (typeof message === "string" && / took too long to /.test(message)) {
      return true;
    }
  }
  return false;
}

export function classifyExtractionFailure(
  stage: TextExtractionStage,
  error: unknown,
): TextExtractionErrorKind {
  if (isTimeoutError(error)) return "timeout";
  if (stage === "conversion") return "conversion";
  return "rejected";
}

/** Tags a failure with the stage that produced it, preserving the cause. */
export function extractionStageFailure(
  stage: TextExtractionStage,
  cause: unknown,
): { stage: TextExtractionStage; cause: unknown } {
  return { stage, cause };
}

function unwrapStageFailure(error: unknown): {
  stage: TextExtractionStage;
  cause: unknown;
} {
  if (
    error !== null &&
    typeof error === "object" &&
    "stage" in error &&
    "cause" in error &&
    ((error as { stage?: unknown }).stage === "getPage" ||
      (error as { stage?: unknown }).stage === "getTextContent" ||
      (error as { stage?: unknown }).stage === "conversion")
  ) {
    const tagged = error as { stage: TextExtractionStage; cause: unknown };
    return { stage: tagged.stage, cause: tagged.cause };
  }
  return { stage: "getTextContent", cause: error };
}

export function shouldRetryExtraction(
  status: TextExtractionStatus,
  attempt: number,
): boolean {
  return status === "error" && attempt < MAX_TEXT_EXTRACTION_ATTEMPTS;
}

/** Only a completed extraction may be stamped as the current result. */
export function canStampDetectionCurrent(status: TextExtractionStatus): boolean {
  return status !== "error";
}

/** Native-only fallback is authorised only by a genuine completed zero. */
export function canRunNativeFallback(status: TextExtractionStatus): boolean {
  return status === "empty";
}

export type TextExtractionRunnerOptions = {
  /** True when the cycle is stale (bytes/page changed, effect cleaned up). */
  isCancelled?: () => boolean;
  /** Extra gate checked before the automatic retry (e.g. same document). */
  canRetry?: () => boolean;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

/**
 * Runs one bounded extraction cycle: attempt, and on failure exactly one
 * automatic retry after a short settle delay. The attempt callback must
 * perform a fresh extraction each call and tag failures with
 * extractionStageFailure so timeout/rejected/conversion stay distinct.
 * A cancelled cycle stamps nothing: callers must not write state for it.
 */
export async function runTextExtractionAttempts<Run>(
  attemptExtraction: (attempt: number) => Promise<readonly Run[]>,
  options: TextExtractionRunnerOptions = {},
): Promise<TextExtractionOutcome<Run>> {
  const isCancelled = options.isCancelled ?? (() => false);
  const canRetry = options.canRetry ?? (() => true);
  const retryDelayMs = options.retryDelayMs ?? TEXT_EXTRACTION_RETRY_DELAY_MS;
  const sleep =
    options.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, ms);
      }));

  for (let attempt = 1; attempt <= MAX_TEXT_EXTRACTION_ATTEMPTS; attempt += 1) {
    if (isCancelled()) return { kind: "cancelled", attempts: attempt - 1 };
    try {
      const runs = await attemptExtraction(attempt);
      if (isCancelled()) return { kind: "cancelled", attempts: attempt };
      return classifyExtractionSuccess(runs.length) === "ok"
        ? { kind: "ok", runs, attempts: attempt }
        : { kind: "empty", runs, attempts: attempt };
    } catch (error) {
      if (isCancelled()) return { kind: "cancelled", attempts: attempt };
      const { stage, cause } = unwrapStageFailure(error);
      const errorKind = classifyExtractionFailure(stage, cause);
      if (!shouldRetryExtraction("error", attempt)) {
        return { kind: "error", errorKind, attempts: attempt, error: cause };
      }
      if (!canRetry()) return { kind: "cancelled", attempts: attempt };
      await sleep(retryDelayMs);
      if (isCancelled() || !canRetry()) {
        return { kind: "cancelled", attempts: attempt };
      }
    }
  }
  // Unreachable: the loop always returns on the final attempt. Kept as a
  // fail-closed error rather than a fabricated empty result.
  return {
    kind: "error",
    errorKind: "rejected",
    attempts: MAX_TEXT_EXTRACTION_ATTEMPTS,
    error: new Error("Text extraction attempts exhausted."),
  };
}
