"use client";

import { useEffect, useState } from "react";
import { captureClientError } from "@/lib/errors/client";
import {
  isNonActionableGlobalClientError,
  isStaleChunkLoadError,
  STALE_CHUNK_MESSAGE,
} from "@/lib/errors/classification";

const DISMISS_KEY = "lumeo-chunk-prompt-dismissed-at";
const RELOAD_KEY = "lumeo-chunk-reload-at";
const DISMISS_WINDOW_MS = 10 * 60 * 1000;
const RELOAD_LOOP_WINDOW_MS = 60 * 1000;

function recent(key: string, windowMs: number): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(key) ?? "0");
    return Number.isFinite(at) && at > 0 && Date.now() - at < windowMs;
  } catch { return false; }
}
function stamp(key: string) {
  try { window.sessionStorage.setItem(key, String(Date.now())); } catch { /* in-page state still guards */ }
}

/**
 * Root-layout monitor for script errors + unhandled rejections.
 * Stale-deploy chunk failures get one loop-guarded reload prompt (never
 * automatic, so unsaved PDF work is not lost) and one fixed report
 * category instead of a critical row per old chunk URL.
 */
export function ErrorMonitor() {
  const [showUpdate, setShowUpdate] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  useEffect(() => {
    let reportedChunk = false;
    function handleChunkFailure() {
      if (!reportedChunk) {
        reportedChunk = true;
        void captureClientError({ message: STALE_CHUNK_MESSAGE, component: "ErrorMonitor", source: "client", severity: "medium" });
      }
      if (recent(DISMISS_KEY, DISMISS_WINDOW_MS)) return;
      setReloadFailed(recent(RELOAD_KEY, RELOAD_LOOP_WINDOW_MS));
      setShowUpdate(true);
    }
    function handleError(event: ErrorEvent) {
      const message = event.message || "Unhandled error";
      if (isNonActionableGlobalClientError(message)) return;
      if (isStaleChunkLoadError(message)) return handleChunkFailure();
      void captureClientError({ message: "Unhandled client error", source: "client", severity: "medium" });
    }
    function handleRejection(event: PromiseRejectionEvent) {
      const reason = event.reason;
      const message = reason instanceof Error ? reason.message : String(reason);
      if (isNonActionableGlobalClientError(message)) return;
      if (isStaleChunkLoadError(message)) return handleChunkFailure();
      void captureClientError({ message: "Unhandled client promise rejection", source: "unhandled_rejection", severity: "medium" });
    }
    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);
    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);
  if (!showUpdate) return null;
  return (
    <div role="alert" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md flex-wrap items-center justify-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm text-neutral-900 shadow-lg">
      <span>{reloadFailed ? "Update did not load. Check your connection, then reload." : "A new version is available. Save your work, then reload."}</span>
      <button type="button" className="min-h-11 rounded-xl bg-emerald-700 px-4 font-semibold text-white" onClick={() => { stamp(RELOAD_KEY); window.location.reload(); }}>Reload</button>
      <button type="button" className="min-h-11 rounded-xl border border-black/15 px-4 font-semibold" onClick={() => { stamp(DISMISS_KEY); setShowUpdate(false); }}>Later</button>
    </div>
  );
}
