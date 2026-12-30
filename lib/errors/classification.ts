/**
 * Classifies global browser errors that are transport teardown signals rather
 * than actionable application failures.
 *
 * React production error #412 decodes to "Connection closed." It can be emitted
 * when an RSC/Flight stream is intentionally interrupted by reload/navigation
 * or by a transient network disconnect. Lumeo already prevents stale/cross-
 * variant RSC reuse at the Cloudflare response layer (private/no-store + Vary),
 * so this signature should not create an application-error incident.
 *
 * Keep this matcher intentionally exact. Other React errors, dynamic-import
 * failures, and ordinary network/application exceptions must continue to be
 * reported.
 */
const REACT_CONNECTION_CLOSED =
  /^Minified React error #412; visit https:\/\/react\.dev\/errors\/412\b/;

export function isNonActionableGlobalClientError(message: string): boolean {
  return REACT_CONNECTION_CLOSED.test(message.trim());
}

/**
 * Stale-deploy chunk failures: the page HTML was cached from an older
 * deploy and references JS chunks that no longer exist (or the network
 * dropped mid-import). Root fix is recovery, not an incident per chunk
 * URL: prompt one reload to fetch the current build, loop-guarded, and
 * report one fixed category. Patterns are the exact browser messages.
 */
const STALE_CHUNK_PATTERNS = [
  /Failed to fetch dynamically imported module/i,
  /ChunkLoadError/i,
  /Loading chunk [\w-]+ failed/i,
  /Importing a module script failed/i,
  /Failed to resolve module specifier/i,
  /error loading dynamically imported module/i,
];

export function isStaleChunkLoadError(message: string): boolean {
  return STALE_CHUNK_PATTERNS.some((pattern) => pattern.test(message));
}

export const STALE_CHUNK_MESSAGE = "Stale app version (chunk load failure)";
