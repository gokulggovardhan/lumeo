import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarizeHealthStatus } from "../lib/admin/health-status.ts";
import { PUBLIC_ROUTE_PATHS } from "../lib/public-site/routes.ts";

function read(path: string) {
  return readFileSync(path, "utf8");
}

test("health summary distinguishes required and optional dependencies", () => {
  assert.equal(summarizeHealthStatus([
    { status: "ok", required: true },
    { status: "not_configured", required: false },
  ]), "ok");
  assert.equal(summarizeHealthStatus([
    { status: "ok", required: true },
    { status: "not_configured", required: true },
  ]), "not_configured");
  assert.equal(summarizeHealthStatus([
    { status: "ok", required: true },
    { status: "down", required: false },
  ]), "degraded");
  assert.equal(summarizeHealthStatus([
    { status: "degraded", required: true },
    { status: "ok", required: false },
  ]), "degraded");
  assert.equal(summarizeHealthStatus([
    { status: "down", required: true },
    { status: "ok", required: false },
  ]), "down");
});

test("Admin SEO and sitemap share one intentional public route registry", () => {
  const sitemap = `${read("app/sitemap.ts")}\n${read("lib/public-site/sitemap.ts")}`;
  const seo = read("app/admin/(protected)/seo/page.tsx");

  assert.match(sitemap, /PUBLIC_ROUTE_CONFIG/);
  assert.match(seo, /PUBLIC_ROUTE_PATHS/);
  assert.equal(new Set(PUBLIC_ROUTE_PATHS).size, PUBLIC_ROUTE_PATHS.length);
  assert.ok(PUBLIC_ROUTE_PATHS.includes("/heic-to-jpeg"));
  assert.ok(PUBLIC_ROUTE_PATHS.includes("/pdf/html-to-pdf"));
  assert.ok(PUBLIC_ROUTE_PATHS.includes("/contact"));
  assert.ok(PUBLIC_ROUTE_PATHS.every((route) => !route.startsWith("/admin")));
  assert.ok(PUBLIC_ROUTE_PATHS.every((route) => !route.startsWith("/api")));
  assert.equal(PUBLIC_ROUTE_PATHS.includes("/features"), false);
});

test("Admin Errors renders sanitized diagnostics as inert expandable text", () => {
  const errorsPage = read("app/admin/(protected)/errors/page.tsx");

  assert.match(errorsPage, /sanitizeErrorDiagnostic/);
  assert.match(errorsPage, /<pre/);
  assert.match(errorsPage, /safeStack/);
  assert.doesNotMatch(errorsPage, /\{log\.stack\}/);
  assert.doesNotMatch(errorsPage, /dangerouslySetInnerHTML/);
});

test("maintenance mode has explicit two-stage enable confirmation and server enforcement", () => {
  const settings = read("app/admin/(protected)/settings/page.tsx");
  const button = read("components/admin/MaintenanceModeSubmitButton.tsx");
  const action = read("app/admin/(protected)/settings/actions.ts");

  assert.match(settings, /MaintenanceModeSubmitButton wasEnabled=\{enabled\}/);
  assert.match(settings, /aria-label=/);
  assert.match(button, /role="alertdialog"/);
  assert.match(button, /Enable maintenance mode/);
  assert.match(button, /maintenance_confirmation/);
  assert.match(button, /\bCancel\b/);
  assert.doesNotMatch(button, /window\.confirm/);
  assert.match(action, /requireAdmin\(\)/);
  assert.match(action, /canManageSettings\(admin\.role\)/);
  assert.match(action, /maintenance_confirmation/);
  assert.match(action, /confirm-enable/);
  assert.match(action, /if \(error\) return errorState/);
  assert.ok(
    action.indexOf("if (error) return errorState") <
      action.indexOf("await writeAuditLog"),
  );
  assert.match(action, /maintenance mode/);
  assert.match(action, /changes: \{ key, enabled \}/);
});

test("Dashboard avoids retired status queries and reads current operational sources directly", () => {
  const data = read("lib/admin/data.ts");
  const page = read("app/admin/(protected)/page.tsx");

  assert.doesNotMatch(data, /getSystemStatus/);
  assert.doesNotMatch(data, /auditActions24h/);
  assert.doesNotMatch(data, /homepage_tool_slots/);
  assert.doesNotMatch(data, /latestDailyMetricDate/);
  assert.doesNotMatch(page, /getSystemStatus/);
  assert.match(page, /getVerifiedTraffic\(/);
  assert.match(page, /getErrorLogSummary\(\)/);
  assert.match(page, /getUnreadInboxCount\(\)/);
  // Admin B1 slim: Audit/Errors/Analytics detail is not duplicated here.
  assert.doesNotMatch(page, /getAuditLogs/);
  assert.doesNotMatch(page, /getUnresolvedErrorLogs/);
  assert.doesNotMatch(page, /processingCancelled/);
  assert.doesNotMatch(page, /unreconciledStarts/);
  assert.match(page, /Requires attention/);
});

test("browser error capture stays behind the same-origin application boundary", () => {
  const client = read("lib/errors/client.ts");
  const route = read("app/api/error-report/route.ts");

  assert.match(client, /fetch\("\/api\/error-report"/);
  assert.match(client, /credentials: "same-origin"/);
  assert.doesNotMatch(client, /createClient\(\)/);
  assert.doesNotMatch(client, /\.rpc\("record_error_event"/);

  assert.match(route, /createClient/);
  assert.match(route, /\.rpc\("record_error_event"/);
  assert.match(route, /sameOriginPageUrl/);
  assert.match(route, /LUMEO_BUILD_SHA/);
  assert.match(route, /rate limit/i);
});

test("error-ingestion hardening keeps counters private and covers null-session abuse", () => {
  const migration = read("supabase/migrations/20260919170000_error_ingest_rate_limit.sql");
  const runtimeTest = read("scripts/verify-error-ingest-rate-limit.mjs");

  assert.match(migration, /create schema if not exists private/);
  assert.match(migration, /private\.error_ingest_rate_limits/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /'anon:null'/);
  assert.match(migration, /'anon:global'/);
  assert.match(migration, /anonymous_global_limit constant integer := 200/);
  assert.match(migration, /revoke execute .* from public/i);
  assert.match(migration, /grant execute .* to anon, authenticated, service_role/i);
  assert.match(runtimeTest, /null-session limit/);
  assert.match(runtimeTest, /authenticated limit/);
  assert.match(runtimeTest, /current_admin_role/);
});

test("Admin request proxy is Cloudflare-native and enforces production edge safety", () => {
  const proxy = read("lib/supabase/proxy.ts");
  const analyticsRoute = read("app/api/analytics/route.ts");
  const packageJson = read("package.json");

  const retiredFunctionsPackage = ["@ver", "cel/functions"].join("");
  assert.ok(!proxy.includes(retiredFunctionsPackage));
  assert.ok(!packageJson.includes(retiredFunctionsPackage));
  assert.doesNotMatch(proxy, /readCloudflareApproximateLocation/);
  assert.match(analyticsRoute, /readCloudflareApproximateLocation/);
  assert.match(proxy, /productionHttpsRedirect/);
  assert.match(proxy, /PRODUCTION_HOSTS/);
  assert.match(proxy, /X-Frame-Options/);
  assert.match(proxy, /X-Content-Type-Options/);
  assert.match(proxy, /Referrer-Policy/);
  assert.match(proxy, /applyAdminCachePolicy/);
});

test("Cloudflare browser bundle statically receives only public Supabase config", () => {
  const envSource = read("lib/supabase/env.ts");
  const vite = read("vite.config.ts");

  assert.match(envSource, /process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(envSource, /process\.env\.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(envSource, /process\.env\[SUPABASE_/);

  assert.match(vite, /"process\.env\.NEXT_PUBLIC_SUPABASE_URL"/);
  assert.match(vite, /"process\.env\.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"/);
  assert.doesNotMatch(vite, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("Admin runtime metadata is Cloudflare-native", () => {
  const health = read("lib/admin/health.ts");
  const overview = read("app/admin/(protected)/page.tsx");
  const timezone = read("lib/admin/timezone.ts");
  const errors = read("lib/errors/server.ts");
  const vite = read("vite.config.ts");

  const retiredEnvPrefix = ["VER", "CEL_"].join("");
  const retiredRuntimeLabel = ["Ver", "cel runtime"].join("");
  for (const source of [health, overview, timezone, errors]) {
    assert.doesNotMatch(source, new RegExp(`${retiredEnvPrefix}[A-Z_]+`));
    assert.ok(!source.includes(retiredRuntimeLabel));
  }
  assert.match(health, /LUMEO_BUILD_SHA/);
  assert.match(health, /LUMEO_DEPLOYMENT_ENV/);
  // Admin B1 slim: Dashboard keeps the build revision; deployment-env
  // identity lives in Health/layout, not duplicated on the Overview.
  assert.match(overview, /LUMEO_BUILD_SHA/);
  assert.match(errors, /LUMEO_BUILD_SHA/);
  assert.match(vite, /WORKERS_CI_COMMIT_SHA/);
  assert.match(vite, /LUMEO_BUILD_SHA/);
});

test("Admin database-backed pages distinguish unavailable data from valid empty state", () => {
  const expectations = [
    ["app/admin/(protected)/analytics/activity/page.tsx", "recentEvents.error", "Verified activity is unavailable"],
    ["app/admin/(protected)/members/page.tsx", "members.error", "Administrator data is unavailable"],
    ["app/admin/(protected)/seo/page.tsx", "seo.error", "SEO records are unavailable"],
    ["app/admin/(protected)/settings/page.tsx", "settings.error", "Live settings are unavailable"],
    ["app/admin/(protected)/tools/page.tsx", "tools.error || categories.error", "Tool catalog is unavailable"],
    ["app/admin/(protected)/announcements/page.tsx", "announcements.error", "Announcements are unavailable"],
    ["app/admin/(protected)/errors/page.tsx", "summary.error || logs.error", "Error monitoring data is unavailable"],
    ["app/admin/(protected)/audit/page.tsx", "logs.error", "Audit records are unavailable"],
  ] as const;

  for (const [path, errorCheck, message] of expectations) {
    const source = read(path);
    assert.ok(source.includes(errorCheck), `${path} must inspect its read error state`);
    assert.ok(source.includes(message), `${path} must explain unavailable data`);
  }
});

test("Audit filters reject malformed date input without throwing", () => {
  const audit = read("app/admin/(protected)/audit/page.tsx");
  const filters = read("lib/admin/governance-filters.ts");
  assert.match(audit, /resolveAuditFilters/);
  assert.match(filters, /function parseIsoDate/);
  assert.match(filters, /Number\.isNaN\(date\.getTime\(\)\)/);
  assert.match(filters, /date\.toISOString\(\)\.slice\(0, 10\) !== value/);
  assert.doesNotMatch(audit, /new Date\(params\.start\)\.toISOString/);
  assert.match(audit, /if \(!canView\)/);
});

test("Analytics recent-feed failure does not invalidate verified aggregate analytics", () => {
  const analytics = read("app/admin/(protected)/analytics/page.tsx");
  assert.match(analytics, /recent\.error/);
  assert.match(analytics, /The selected-range aggregate above remains valid/);
});


test("Inbox delete authorization is enforced in both UI action and database RLS", () => {
  const permissions = read("lib/admin/permissions.ts");
  const action = read("app/admin/(protected)/inbox/actions.ts");
  const migration = read("supabase/migrations/20260920110000_feedback_queries_delete_roles.sql");

  assert.match(permissions, /canManageInbox/);
  assert.match(permissions, /role === "owner" \|\| role === "admin"/);
  assert.match(action, /canManageInbox\(admin\.role\)/);
  assert.match(migration, /for delete/);
  assert.match(migration, /can_manage_content\(\)/);
  assert.doesNotMatch(
    migration,
    /for delete[\s\S]*?using \(public\.is_active_admin\(\)\)/,
  );
});


test("Admin Console uses IST consistently for display, scheduling, and audit date bounds", () => {
  const timezone = read("lib/admin/timezone.ts");
  const auditFilters = read("lib/admin/governance-filters.ts");
  const announcements = read("app/admin/(protected)/announcements/actions.ts");
  const dashboard = read("app/admin/(protected)/page.tsx");
  const audit = read("app/admin/(protected)/audit/page.tsx");
  const errors = read("app/admin/(protected)/errors/page.tsx");
  const members = read("app/admin/(protected)/members/page.tsx");
  const tools = read("app/admin/(protected)/tools/page.tsx");
  const seo = read("app/admin/(protected)/seo/page.tsx");
  const settings = read("app/admin/(protected)/settings/page.tsx");
  const activity = read("components/admin/analytics/RecentActivityTable.tsx");
  const topbar = read("components/admin/AdminTopbar.tsx");
  const mobile = read("components/admin/ControlCenterMobileNav.tsx");

  assert.match(timezone, /ADMIN_TIMEZONE = "Asia\/Kolkata"/);
  assert.match(timezone, /return `\$\{formatted\} IST`/);
  assert.match(timezone, /istCalendarDateStartToUtcIso/);
  assert.match(auditFilters, /istCalendarDateStartToUtcIso\(startDate\)/);
  assert.match(auditFilters, /istCalendarDateStartToUtcIso\(endDate, 1\)/);
  assert.match(announcements, /istInputValueToUtcIso/);

  for (const [source, marker] of [
    [dashboard, "Today (IST)"],
    [audit, "Time (IST)"],
    [errors, "First seen (IST)"],
    [members, "Last sign-in (IST)"],
    [tools, "Updated (IST)"],
    [seo, "Updated (IST)"],
    [settings, "Updated (IST)"],
    [activity, "Time (IST)"],
    [topbar, "Cloudflare · IST"],
    [mobile, "Cloudflare · IST"],
  ] as const) {
    assert.ok(source.includes(marker), `missing IST marker: ${marker}`);
  }
});

test("Dashboard surfaces maintenance tools without duplicating the Tools page", () => {
  const dashboard = read("app/admin/(protected)/page.tsx");
  // Admin B1 slim removed the Tool activity block; maintenance attention
  // (the operational signal) is retained and links to /admin/tools.
  assert.match(dashboard, /maintenanceTools/);
  assert.match(dashboard, /tool\.status === "maintenance"/);
  assert.doesNotMatch(dashboard, /Tool activity/);
  assert.doesNotMatch(dashboard, /topToolsByOpens/);
});


test("Admin Health scopes analytics checks to the IST calendar day", () => {
  const health = read("lib/admin/health.ts");
  assert.match(health, /import \{ istIsoDate \} from "@\/lib\/admin\/timezone"/);
  assert.match(health, /const today = istIsoDate\(\);/);
  assert.doesNotMatch(health, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
});

test("Cloudflare Worker configuration stays deployable on the production Free plan", () => {
  const wrangler = read("wrangler.jsonc");
  const verifier = read("scripts/verify-cloudflare-worker-config.mjs");
  const workflow = read(".github/workflows/lumeo-ci.yml");

  assert.doesNotMatch(wrangler, /"cpu_ms"/);
  assert.match(verifier, /Workers Free/);
  assert.match(verifier, /limits\.cpu_ms/);
  assert.match(verifier, /generatedPath/);
  assert.match(workflow, /Verify Cloudflare Worker plan compatibility/);
  assert.match(workflow, /verify-cloudflare-worker-config\.mjs dist\/server\/wrangler\.json/);
});


test("error lifecycle is recurrence-aware and development telemetry cannot pollute production", () => {
  const migration = read("supabase/migrations/20260927165500_error_lifecycle_recurrence.sql");
  const actions = read("app/admin/(protected)/errors/actions.ts");
  const page = read("app/admin/(protected)/errors/page.tsx");
  const clientCapture = read("lib/errors/client.ts");
  const serverCapture = read("lib/errors/server.ts");

  assert.match(migration, /fixed_pending_verification/);
  assert.match(migration, /recurrence_after_fix = true/);
  assert.match(migration, /status = case[\s\S]*then 'open'/);
  assert.match(migration, /git_sha = coalesce\(excluded\.git_sha/);
  assert.match(actions, /ERROR_VERIFICATION_WINDOW_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(actions, /markErrorFixDeployed/);
  assert.match(actions, /last_fix_sha/);
  assert.match(page, /Fix deployed/);
  assert.match(page, /Resolve after 24h/);
  assert.match(page, /Recurred after fix/);
  assert.match(clientCapture, /process\.env\.NODE_ENV !== "production"/);
  assert.match(serverCapture, /process\.env\.NODE_ENV !== "production"/);
});

test("operation analytics exposes starts without a terminal outcome instead of hiding them", () => {
  const page = read("app/admin/(protected)/analytics/page.tsx");

  assert.match(
    page,
    /processingStarted[\s\S]*processingSucceeded[\s\S]*processingFailed[\s\S]*processingCancelled/,
  );
  assert.match(page, /Processing Cancelled/);
  assert.match(page, /No terminal event/);
  assert.match(page, /value={summary!\.unfinishedAttempts}/);
  assert.match(page, /server-assigned attempt IDs/);
  assert.doesNotMatch(page, /Started minus succeeded, failed and cancelled/);
});


test("error verification distinguishes legacy history and automatically resolves only recurrence-free fixes", () => {
  const migration = read(
    "supabase/migrations/20260927180000_error_verification_automation.sql",
  );
  const workflow = read(".github/workflows/error-fix-verification.yml");
  const errorsData = read("lib/admin/errors.ts");
  const errorsPage = read("app/admin/(protected)/errors/page.tsx");
  const actions = read("app/admin/(protected)/errors/actions.ts");

  assert.match(migration, /resolution_provenance/);
  assert.match(migration, /error_logs_resolution_metadata_check/);
  assert.match(migration, /legacy_manual/);
  assert.match(migration, /automated_verified_fix/);
  assert.match(migration, /fix_deployed_at <= now\(\) - interval '24 hours'/);
  assert.match(migration, /last_seen_at <= fix_deployed_at/);
  assert.match(migration, /recurrence_after_fix = false/);
  assert.match(migration, /error_log\.automated_verified/);
  assert.match(migration, /verification_window_hours/);
  assert.match(workflow, /private\.verify_matured_error_fixes\(\)/);
  assert.match(workflow, /SUPABASE_DB_URL/);
  assert.match(errorsData, /verifiedResolvedCount/);
  assert.match(errorsData, /legacyResolvedCount/);
  assert.match(errorsPage, /Verified resolved/);
  assert.match(errorsPage, /Legacy resolved/);
  assert.match(actions, /resolution_provenance: "verified_fix"/);
  assert.match(actions, /verified_at/);
});

test("conversion analytics tracks explicit cancellations separately and keeps failure stages privacy-safe", () => {
  const migration = read(
    "supabase/migrations/20260927181500_conversion_terminal_diagnostics.sql",
  );
  const analyticsTypes = read("lib/analytics/types.ts");
  const analyticsClient = read("lib/analytics/client.ts");
  const word = read("components/pdf/WordToPdfTool.tsx");
  const pdf = read("components/pdf/PdfToWordTool.tsx");
  const analyticsPage = read("app/admin/(protected)/analytics/page.tsx");

  assert.match(migration, /processing_cancelled/);
  assert.match(migration, /failure_stage/);
  assert.match(migration, /get_admin_conversion_diagnostics/);
  assert.doesNotMatch(migration, /filename|file_name|document_content|raw_error/i);
  assert.match(analyticsTypes, /"processing_cancelled"/);
  assert.match(analyticsClient, /failureStage: input\.failureStage/);
  const analyticsRoute = read("app/api/analytics/route.ts");
  assert.match(analyticsRoute, /p_failure_stage: input\.failureStage/);

  for (const source of [word, pdf]) {
    assert.match(source, /eventName: "processing_cancelled"/);
    assert.match(source, /failureStage/);
    assert.match(source, /if \(currentSession !== sessionRef\.current\) return/);
  }

  assert.match(analyticsPage, /Processing Cancelled/);
  assert.match(analyticsPage, /Failure stages/);
  assert.match(analyticsPage, /Cancellation stages/);
});
