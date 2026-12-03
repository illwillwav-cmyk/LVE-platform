-- Site search without AI (spec 2026-12-01-lve-smart-gantt-device-wizard-design.md, "Owner answers"):
-- the words inside a site's uploaded files, and one search over its notes, Jobber notes, devices and files.
-- Tech-readable: no money column. Everything is read under the caller's own RLS.

-- The text of an uploaded file, extracted once on the server (POST /api/site-files/<id>/text, or the backfill script).
-- One row per file, gone with it. Written only with the secret key (no insert/update grant to authenticated).
create table public.site_file_texts (
  file_id uuid primary key references public.site_files on delete cascade,
  body text not null default '',
  extracted_at timestamptz not null default now()
);

alter table public.site_file_texts enable row level security;
-- whoever may read the file's row (office: every file; crew on a job at the site: its crew files) reads its words
create policy site_file_texts_select on public.site_file_texts for select to authenticated
  using (exists (select 1 from public.site_files f where f.id = site_file_texts.file_id));
revoke all on public.site_file_texts from anon, authenticated;
grant select on public.site_file_texts to authenticated;

-- One search over a site. Security invoker: each table answers under its own RLS, so a tech gets only the site notes,
-- Jobber notes, devices and crew files they could already open, and a customer's Jobber notes keep their rule.
-- p_customer_id brings in the customer's Jobber notes (a tech cannot read properties to find it).
create function public.search_site(p_property_id uuid, p_customer_id uuid, p_query text)
returns table (kind text, id uuid, title text, snippet text, storage_path text, rank real)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select websearch_to_tsquery('english', btrim(p_query)) as tsq,
           '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    where char_length(btrim(coalesce(p_query, ''))) >= 2
  ), hits as (
    select 'note'::text as kind, n.id, 'Site note'::text as title,
           ts_headline('english', n.body, q.tsq, 'MaxFragments=1,MaxWords=25,MinWords=8') as snippet, null::text as storage_path,
           ts_rank(to_tsvector('english', n.body), q.tsq) as rank
      from public.site_notes n, q
     where n.property_id = p_property_id and to_tsvector('english', n.body) @@ q.tsq
    union all
    select 'jobber_note', jn.id,
           case when jn.kind = 'customer' then 'Jobber customer note' else 'Jobber note, job #' || jn.job_number end,
           ts_headline('english', jn.body, q.tsq, 'MaxFragments=1,MaxWords=25,MinWords=8'), null,
           ts_rank(to_tsvector('english', jn.body), q.tsq)
      from public.jobber_notes jn, q
     where (jn.property_id = p_property_id or (jn.kind = 'customer' and jn.customer_id = p_customer_id))
       and to_tsvector('english', jn.body) @@ q.tsq
    union all
    select 'device', d.id, coalesce(nullif(d.label, ''), 'Device') || ' · ' || d.location,
           concat_ws(' · ', nullif(btrim(d.manufacturer || ' ' || d.model), ''), host(d.ip), nullif(d.serial, ''), upper(d.mac::text)), null,
           -- an exact IP, serial or MAC ranks first; a part of one (192.168.1.) still finds it
           case when host(d.ip) = btrim(p_query) or lower(d.serial) = lower(btrim(p_query)) or d.mac::text = lower(btrim(p_query)) then 2::real else 1::real end
      from public.devices d, q
     where d.property_id = p_property_id and d.status = 'active'
       and (to_tsvector('simple', concat_ws(' ', d.label, d.location, d.serial, d.mac::text, host(d.ip))) @@ q.tsq
            or concat_ws(' ', d.label, d.location, d.serial, d.mac::text, host(d.ip)) ilike q.pat)
    union all
    select 'file', f.id, f.file_name,
           case when t.body <> '' and to_tsvector('english', t.body) @@ q.tsq
                then ts_headline('english', t.body, q.tsq, 'MaxFragments=1,MaxWords=25,MinWords=8') else '' end,
           f.storage_path,
           ts_rank(to_tsvector('english', f.file_name || ' ' || coalesce(t.body, '')), q.tsq)
      from public.site_files f left join public.site_file_texts t on t.file_id = f.id, q
     where f.property_id = p_property_id
       and (to_tsvector('english', f.file_name || ' ' || coalesce(t.body, '')) @@ q.tsq or f.file_name ilike q.pat)
  )
  select * from hits order by rank desc, title limit 40
$$;
revoke execute on function public.search_site(uuid, uuid, text) from public, anon;
grant execute on function public.search_site(uuid, uuid, text) to authenticated;
