begin;

create extension if not exists pgcrypto;

-- Stored admin backups (owner-approved 2026-12-26: existing Supabase, ₹0).
-- Scope is admin-managed data ONLY: tool_categories, pdf_tools,
-- announcements, seo_settings, site_settings. User documents, passwords,
-- secrets, feedback PII, analytics and audit payloads are never stored here.
create table if not exists public.admin_backups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('daily', 'monthly', 'manual')),
  backup_date date not null default (now() at time zone 'utc')::date,
  payload jsonb not null,
  checksum_sha256 text not null check (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  counts jsonb not null,
  total_rows integer not null check (total_rows >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.admin_backups is
  'Stored Lumeo admin backups: admin-managed catalog/announcements/SEO/settings only. Never user documents, passwords, secrets or feedback PII.';

-- One scheduled backup per UTC day; manual backups are unlimited and are
-- never auto-deleted by retention.
create unique index if not exists admin_backups_scheduled_date_idx
  on public.admin_backups (backup_date)
  where kind in ('daily', 'monthly');
create index if not exists admin_backups_created_at_idx
  on public.admin_backups (created_at desc);

alter table public.admin_backups enable row level security;

revoke all on table public.admin_backups from anon;
revoke all on table public.admin_backups from authenticated;
grant select, insert, delete on table public.admin_backups to authenticated;
grant select, insert, update, delete on table public.admin_backups to service_role;

drop policy if exists "Owners can read stored admin backups" on public.admin_backups;
create policy "Owners can read stored admin backups"
  on public.admin_backups for select to authenticated
  using (public.is_owner());

drop policy if exists "Owners can create stored admin backups" on public.admin_backups;
create policy "Owners can create stored admin backups"
  on public.admin_backups for insert to authenticated
  with check (public.is_owner() and kind = 'manual');

drop policy if exists "Owners can delete stored admin backups" on public.admin_backups;
create policy "Owners can delete stored admin backups"
  on public.admin_backups for delete to authenticated
  using (public.is_owner());

-- Scheduled snapshot + retention (7 daily + 12 monthly, manual kept).
-- Runs as definer so pg_cron needs no user session; it reads only the five
-- admin-managed tables and writes only admin_backups.
create or replace function public.create_scheduled_admin_backup()
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_kind text := case when extract(day from (now() at time zone 'utc')) = 1
                      then 'monthly' else 'daily' end;
  v_date date := (now() at time zone 'utc')::date;
  v_data jsonb;
  v_counts jsonb;
  v_total integer;
  v_checksum text;
  v_id uuid;
begin
  select jsonb_build_object(
    'tool_categories', coalesce((select jsonb_agg(to_jsonb(t)) from public.tool_categories t), '[]'::jsonb),
    'pdf_tools', coalesce((select jsonb_agg(to_jsonb(t)) from public.pdf_tools t), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(to_jsonb(t)) from public.announcements t), '[]'::jsonb),
    'seo_settings', coalesce((select jsonb_agg(to_jsonb(t)) from public.seo_settings t), '[]'::jsonb),
    'site_settings', coalesce((select jsonb_agg(to_jsonb(t)) from public.site_settings t), '[]'::jsonb)
  ) into v_data;

  v_counts := jsonb_build_object(
    'tool_categories', jsonb_array_length(v_data -> 'tool_categories'),
    'pdf_tools', jsonb_array_length(v_data -> 'pdf_tools'),
    'announcements', jsonb_array_length(v_data -> 'announcements'),
    'seo_settings', jsonb_array_length(v_data -> 'seo_settings'),
    'site_settings', jsonb_array_length(v_data -> 'site_settings')
  );
  v_total := (v_counts ->> 'tool_categories')::integer
           + (v_counts ->> 'pdf_tools')::integer
           + (v_counts ->> 'announcements')::integer
           + (v_counts ->> 'seo_settings')::integer
           + (v_counts ->> 'site_settings')::integer;
  v_checksum := encode(digest(convert_to(v_data::text, 'UTF8'), 'sha256'), 'hex');

  insert into public.admin_backups (kind, backup_date, payload, checksum_sha256, counts, total_rows)
  values (
    v_kind,
    v_date,
    jsonb_build_object(
      'format', 'lumeo-admin-backup',
      'version', 1,
      'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'scope', 'admin-managed data only; never user documents, passwords or secrets',
      'tables', jsonb_build_array('tool_categories','pdf_tools','announcements','seo_settings','site_settings'),
      'counts', v_counts,
      'checksumSha256', v_checksum,
      'data', v_data
    ),
    v_checksum,
    v_counts,
    v_total
  )
  on conflict (backup_date) where kind in ('daily', 'monthly') do nothing
  returning id into v_id;

  if v_id is not null then
    insert into public.audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, summary, changes)
    values (null, null, 'backup_scheduled', 'admin_backup', v_id::text,
            'Scheduled ' || v_kind || ' admin backup stored (' || v_total || ' rows).',
            jsonb_build_object('kind', v_kind, 'totalRows', v_total, 'checksumPrefix', left(v_checksum, 12)));
  end if;

  -- Retention: keep newest 7 daily + 12 monthly; manual never auto-deleted.
  delete from public.admin_backups b
  where b.kind = 'daily'
    and b.id not in (
      select id from public.admin_backups
      where kind = 'daily' order by created_at desc limit 7
    );
  delete from public.admin_backups b
  where b.kind = 'monthly'
    and b.id not in (
      select id from public.admin_backups
      where kind = 'monthly' order by created_at desc limit 12
    );

  return v_id;
end;
$$;

revoke all on function public.create_scheduled_admin_backup() from public;
revoke all on function public.create_scheduled_admin_backup() from anon;
revoke all on function public.create_scheduled_admin_backup() from authenticated;
grant execute on function public.create_scheduled_admin_backup() to service_role;

-- Daily automatic backup via pg_cron when the extension is available.
-- Guarded: if pg_cron cannot be enabled here, the table/RLS/function still
-- land and the owner enables pg_cron in the Supabase dashboard, then runs
-- the schedule statement below once. 20:30 UTC = 02:00 IST.
do $$
begin
  create extension if not exists pg_cron;
  if not exists (select 1 from cron.job where jobname = 'lumeo-admin-backup-daily') then
    perform cron.schedule(
      'lumeo-admin-backup-daily',
      '30 20 * * *',
      'select public.create_scheduled_admin_backup()'
    );
  end if;
exception when others then
  raise notice 'pg_cron schedule not created (%). Enable pg_cron, then schedule lumeo-admin-backup-daily.', sqlerrm;
end;
$$;

commit;
