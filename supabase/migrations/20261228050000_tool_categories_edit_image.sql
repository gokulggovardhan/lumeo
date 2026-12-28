begin;

-- Tool categories for the seven tools seeded without one (owner screenshot
-- 2026-12-28: Admin Tools showed category "None" for Crop, Edit,
-- Header & Footer, HEIC to JPEG, Page Numbers, Sign and Watermark).
-- Assignments match lib/public-catalog/fallback.ts: the six PDF tools join
-- Edit & Sign; HEIC to JPEG gets Image Tools (it is not "Convert to PDF").
-- Idempotent: categories upsert by slug and tool rows are only touched
-- while category_id is null, so an owner-set category is never overwritten.
-- Public directory grouping is code-driven and does not change; the public
-- catalog RPC simply returns real category values instead of nulls (its
-- 24h cache may lag this migration; Admin Tools reads the DB directly).
-- Rollback: update public.pdf_tools set category_id = null where slug in
-- ('sign','edit','watermark','crop','page-numbers','header-footer',
-- 'heic-to-jpeg'); delete from public.tool_categories where slug in
-- ('edit-pdf','image-tools'); (FK is ON DELETE SET NULL, so this is safe.)
insert into public.tool_categories (slug, name, description, sort_order)
values
  ('edit-pdf', 'Edit & Sign', 'Edit, sign, and add page details to PDF documents.', 50),
  ('image-tools', 'Image Tools', 'Convert and prepare image files in your browser.', 60)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      sort_order = excluded.sort_order,
      is_active = true;

update public.pdf_tools
set category_id = (select id from public.tool_categories where slug = 'edit-pdf')
where slug in ('sign', 'edit', 'watermark', 'crop', 'page-numbers', 'header-footer')
  and category_id is null;

update public.pdf_tools
set category_id = (select id from public.tool_categories where slug = 'image-tools')
where slug = 'heic-to-jpeg'
  and category_id is null;

-- Fail loudly rather than silently leaving a tool uncategorised or missing.
do $$
begin
  if (select count(distinct slug) from public.pdf_tools
      where slug in ('sign', 'edit', 'watermark', 'crop', 'page-numbers',
                     'header-footer', 'heic-to-jpeg')) <> 7
     or exists (select 1 from public.pdf_tools
                where slug in ('sign', 'edit', 'watermark', 'crop',
                               'page-numbers', 'header-footer', 'heic-to-jpeg')
                  and category_id is null) then
    raise exception 'Tool category backfill incomplete';
  end if;
end $$;

commit;
