begin;

-- Error-intake hardening (Admin "critical errors unresolved" audit).
--
-- Root causes fixed here, at the authoritative RPC boundary:
-- 1. Any anonymous caller could claim severity 'critical', both via
--    /api/error-report and by calling this RPC directly with the public
--    anon key. Untrusted callers are now capped at 'high'; only a
--    service-role caller or an active-admin session records 'critical'.
--    Genuine failures remain visible as open high rows, never dropped.
-- 2. The global error boundary sent raw exception message + stack, so
--    each distinct message became a distinct critical row. GlobalError
--    reports are canonicalised to one fixed category with no raw stack
--    and a route-independent fingerprint (page URL still recorded).
-- 3. Fingerprints now ignore volatile message parts (UUID, long hex,
--    0x address, ISO timestamp, URL query) so one failure class dedupes
--    to one row with a rising occurrence_count. Stored message text,
--    rate limits, lifecycle/recurrence behaviour and grants are
--    unchanged from 20260927165500_error_lifecycle_recurrence.sql.
--
-- Existing error_logs rows are deliberately untouched: the owner
-- triages them from Admin (acknowledge -> fix deployed -> 24h ->
-- resolve, or ignore with reason). Nothing is bulk-resolved or hidden.
--
-- Rollback: re-apply the record_error_event definition from
-- 20260927165500_error_lifecycle_recurrence.sql. No data rollback is
-- needed; rows recorded while this version is live stay valid.

create or replace function public.record_error_event(
  message text,
  stack text default null,
  route text default null,
  component text default null,
  source text default 'client',
  severity text default 'medium',
  browser_family text default null,
  operating_system text default null,
  device_class text default null,
  page_url text default null,
  anonymous_session_id uuid default null,
  build_version text default null,
  git_sha text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleaned_message text := private.sanitize_error_text(coalesce(nullif(btrim(record_error_event.message), ''), 'Unknown error'), 2000);
  cleaned_source text := case when record_error_event.source in ('client', 'server_action', 'route_handler', 'error_boundary', 'unhandled_rejection') then record_error_event.source else 'client' end;
  claimed_severity text := case when record_error_event.severity in ('low', 'medium', 'high', 'critical') then record_error_event.severity else 'medium' end;
  cleaned_severity text;
  trusted_caller boolean;
  cleaned_route text := left(nullif(btrim(record_error_event.route), ''), 300);
  cleaned_component text := left(nullif(btrim(record_error_event.component), ''), 200);
  cleaned_stack text := private.sanitize_error_text(record_error_event.stack, 4000);
  cleaned_page_url text := private.sanitize_error_text(
    split_part(split_part(nullif(btrim(record_error_event.page_url), ''), '?', 1), '#', 1),
    500
  );
  actor_user_id uuid := auth.uid();
  actor_bucket text;
  accepted_count integer;
  computed_fingerprint text;
  inserted_id bigint;
  actor_limit constant integer := 40;
  anonymous_global_limit constant integer := 200;
  rate_window constant interval := interval '5 minutes';
begin
  actor_bucket := case
    when actor_user_id is not null then 'user:' || actor_user_id::text
    when record_error_event.anonymous_session_id is not null then 'session:' || record_error_event.anonymous_session_id::text
    else 'anon:null'
  end;

  -- Severity is caller-claimed and this RPC is directly callable with
  -- the public anon key, so the trust decision lives here, not only in
  -- /api/error-report. Only a service-role caller or an active admin
  -- session may record 'critical'; every other caller is capped at
  -- 'high' so a genuine failure stays visible as an open high row
  -- instead of being dropped or hidden.
  trusted_caller := coalesce(auth.role() = 'service_role', false)
    or (actor_user_id is not null and public.is_active_admin());
  cleaned_severity := case
    when claimed_severity = 'critical' and not trusted_caller then 'high'
    else claimed_severity
  end;

  -- The global (root-layout) boundary reports one fixed category, like
  -- every other boundary. Canonicalise here as well so older cached
  -- clients and direct RPC callers cannot turn raw, volatile exception
  -- text into many distinct rows or store a raw stack. The page URL is
  -- still recorded separately below.
  if cleaned_source = 'error_boundary' and cleaned_component = 'GlobalError' then
    cleaned_message := 'Global route render failure';
    cleaned_route := null;
    cleaned_stack := null;
  end if;

  delete from private.error_ingest_rate_limits
  where window_started_at < now() - interval '1 day';

  accepted_count := null;
  insert into private.error_ingest_rate_limits as limits (
    bucket,
    window_started_at,
    event_count
  )
  values (actor_bucket, now(), 1)
  on conflict (bucket) do update
  set
    window_started_at = case
      when limits.window_started_at <= now() - rate_window then now()
      else limits.window_started_at
    end,
    event_count = case
      when limits.window_started_at <= now() - rate_window then 1
      else limits.event_count + 1
    end
  where
    limits.window_started_at <= now() - rate_window
    or limits.event_count < actor_limit
  returning event_count into accepted_count;

  if accepted_count is null then
    raise exception 'Error reporting rate limit reached.';
  end if;

  if actor_user_id is null then
    accepted_count := null;
    insert into private.error_ingest_rate_limits as limits (
      bucket,
      window_started_at,
      event_count
    )
    values ('anon:global', now(), 1)
    on conflict (bucket) do update
    set
      window_started_at = case
        when limits.window_started_at <= now() - rate_window then now()
        else limits.window_started_at
      end,
      event_count = case
        when limits.window_started_at <= now() - rate_window then 1
        else limits.event_count + 1
      end
    where
      limits.window_started_at <= now() - rate_window
      or limits.event_count < anonymous_global_limit
    returning event_count into accepted_count;

    if accepted_count is null then
      raise exception 'Error reporting rate limit reached.';
    end if;
  end if;

  -- Fingerprint a volatile-normalised copy of the message (UUIDs, long
  -- hex digests, 0x addresses, ISO timestamps and URL query strings do
  -- not create a new incident row). The stored message is unchanged,
  -- and meaningful numbers such as React error codes are preserved.
  computed_fingerprint := encode(
    extensions.digest(
      coalesce(cleaned_route, '') || '|' || coalesce(cleaned_component, '') || '|' ||
      left(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(
                  regexp_replace(cleaned_message,
                    '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}',
                    '<uuid>', 'g'),
                  '0x[0-9a-fA-F]+', '<addr>', 'g'),
                '[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})?',
                '<timestamp>', 'g'),
              '[0-9a-fA-F]{16,}', '<hex>', 'g'),
            '([?][^[:space:]]*)', '', 'g'),
          '[[:space:]]+', ' ', 'g'),
        200),
      'sha256'
    ),
    'hex'
  );

  insert into public.error_logs (
    fingerprint, severity, source, message, stack, route, component,
    browser_family, operating_system, device_class, page_url,
    anonymous_session_id, build_version, git_sha
  )
  values (
    computed_fingerprint, cleaned_severity, cleaned_source, cleaned_message,
    cleaned_stack, cleaned_route, cleaned_component,
    left(nullif(btrim(record_error_event.browser_family), ''), 40),
    left(nullif(btrim(record_error_event.operating_system), ''), 40),
    left(nullif(btrim(record_error_event.device_class), ''), 40),
    cleaned_page_url,
    record_error_event.anonymous_session_id,
    left(nullif(btrim(record_error_event.build_version), ''), 40),
    left(nullif(btrim(record_error_event.git_sha), ''), 40)
  )
  on conflict (fingerprint) do update set
    occurrence_count = public.error_logs.occurrence_count + 1,
    last_seen_at = now(),
    stack = coalesce(excluded.stack, public.error_logs.stack),
    page_url = coalesce(excluded.page_url, public.error_logs.page_url),
    build_version = coalesce(excluded.build_version, public.error_logs.build_version),
    git_sha = coalesce(excluded.git_sha, public.error_logs.git_sha),
    browser_family = coalesce(excluded.browser_family, public.error_logs.browser_family),
    operating_system = coalesce(excluded.operating_system, public.error_logs.operating_system),
    device_class = coalesce(excluded.device_class, public.error_logs.device_class),
    status = case
      when public.error_logs.status in ('resolved', 'fixed_pending_verification')
        then 'open'
      else public.error_logs.status
    end,
    recurrence_after_fix = case
      when public.error_logs.status in ('resolved', 'fixed_pending_verification')
        then true
      else public.error_logs.recurrence_after_fix
    end,
    resolved_at = case
      when public.error_logs.status in ('resolved', 'fixed_pending_verification')
        then null
      else public.error_logs.resolved_at
    end,
    resolved_by = case
      when public.error_logs.status in ('resolved', 'fixed_pending_verification')
        then null
      else public.error_logs.resolved_by
    end
  returning id into inserted_id;

  return inserted_id;
end;
$$;

comment on function public.record_error_event(text, text, text, text, text, text, text, text, text, text, uuid, text, text) is
  'Public error capture with server-side fingerprinting/rate limits. Untrusted callers are capped at high severity (critical requires service-role or active-admin); GlobalError reports are canonicalised to one fixed category. A recurrence automatically reopens resolved or fixed-pending records.';

revoke execute on function public.record_error_event(text, text, text, text, text, text, text, text, text, text, uuid, text, text) from public;
grant execute on function public.record_error_event(text, text, text, text, text, text, text, text, text, text, uuid, text, text) to anon, authenticated, service_role;

commit;
