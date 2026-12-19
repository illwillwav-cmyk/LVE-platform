-- Trash fixes (Dec 19 review of 20261209120000_trash.sql).
-- 1. trash_record refuses what would hide live work: a project with live phase jobs or phases, an approved change
--    order (its money is in the job's baseline), an install job with live warranty calls.
-- 2. A site's devices stay on the site when the job that installed them goes to the Trash.
-- 3. A hidden estimate's proposal link shows nothing, records no view and cannot be signed; the reminder run (secret key)
--    reads the Trash. Hidden = in the Trash, or under something that is (trash_links: customer, site, project, CO's job).
-- 4. Re-uploading a meeting report that is in the Trash takes it out of the Trash.

create or replace function public.trash_record(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_label text;
  v_job text;
  n_est bigint; n_job bigint; n_site bigint;
begin
  if not private.is_office() then raise exception 'Only the office can delete records' using errcode = '42501'; end if;
  if private.trash_table(p_kind) is null then raise exception 'Unknown kind %', p_kind using errcode = '22023'; end if;
  if exists (select 1 from private.trash where kind = p_kind and record_id = p_id) then
    raise exception 'That is already in the Trash' using errcode = 'P0002';
  end if;

  v_label := case p_kind
    when 'estimate' then (select concat_ws(' · ', 'E-' || e.estimate_number, e.title) from public.estimates e where e.id = p_id and not e.is_template)
    when 'job' then (select concat_ws(' · ', 'J-' || j.job_number || coalesce('-' || j.phase_no, ''), j.title) from public.jobs j where j.id = p_id)
    when 'customer' then (select coalesce(nullif(c.company_name, ''), c.name) from public.customers c where c.id = p_id)
    when 'site' then (select coalesce(nullif(s.name, ''), concat_ws(', ', nullif(s.street1, ''), nullif(s.city, ''))) from public.properties s where s.id = p_id)
    when 'walk' then (select coalesce(nullif(w.title, ''), w.site_address, 'Job walk') from public.job_walks w where w.id = p_id)
    when 'meeting_report' then (select m.report || ' · ' || m.report_date from public.meeting_reports m where m.id = p_id)
    when 'purchase_order' then (select concat_ws(' · ', 'PO ' || po.po_number, po.vendor_name) from public.job_purchase_orders po where po.id = p_id)
  end;
  if v_label is null then raise exception 'Not found' using errcode = 'P0002'; end if;

  -- A customer, site or estimate goes only once what is under it has gone.
  if p_kind in ('customer', 'site') then
    select count(*) into n_est from public.estimates e
     where (case p_kind when 'customer' then e.customer_id else e.property_id end) = p_id and not e.is_template
       and e.id not in (select private.trashed('estimate'));
    select count(*) into n_job from public.jobs j
     where (case p_kind when 'customer' then j.customer_id else j.property_id end) = p_id and j.id not in (select private.trashed('job'));
    n_site := case when p_kind = 'customer' then (select count(*) from public.properties s
      where s.customer_id = p_id and s.id not in (select private.trashed('site'))) else 0 end;
    if n_est + n_job + n_site > 0 then
      raise exception '% still has %. Delete those first.', v_label,
        private.trash_counts(array[private.trash_n(n_est, 'estimate'), private.trash_n(n_job, 'job'), private.trash_n(n_site, 'site')]);
    end if;
  elsif p_kind = 'estimate' then
    -- a project's phase jobs carry it in project_estimate_id
    select 'J-' || j.job_number || coalesce('-' || j.phase_no, '') into v_job from public.jobs j
     where (j.estimate_id = p_id or j.project_estimate_id = p_id) and j.id not in (select private.trashed('job'))
     order by j.phase_no nulls first limit 1;
    if v_job is not null then
      raise exception '% has job %. Delete the job first.', (select e.title from public.estimates e where e.id = p_id), v_job;
    end if;
    select count(*) into n_est from public.estimates e
     where e.parent_estimate_id = p_id and e.id not in (select private.trashed('estimate'));
    if n_est > 0 then
      raise exception '% still has %. Delete those first.', (select e.title from public.estimates e where e.id = p_id), private.trash_n(n_est, 'phase');
    end if;
    -- an approved change order's money is in its job's baseline; hiding it would drop the job's sold value
    select 'J-' || j.job_number || coalesce('-' || j.phase_no, '') into v_job from public.job_baseline b join public.jobs j on j.id = b.job_id
     where b.change_order_id = p_id and j.id not in (select private.trashed('job')) limit 1;
    if v_job is not null then
      raise exception '% is an approved change order on %. It cannot be deleted.', (select e.title from public.estimates e where e.id = p_id), v_job;
    end if;
  elsif p_kind = 'job' then
    -- a warranty call is its own job; it would vanish under the install job
    select 'J-' || w.job_number || coalesce('-' || w.phase_no, '') into v_job from public.jobs w
     where w.warranty_of_job_id = p_id and w.id not in (select private.trashed('job')) order by w.job_number limit 1;
    if v_job is not null then
      raise exception '% has service call %. Delete the service call first.', v_label, v_job;
    end if;
  end if;

  insert into private.trash (kind, record_id, label, deleted_by) values (p_kind, p_id, v_label, auth.uid());
end $$;


-- A device belongs to its site; the installing job is only where it came from. Same rule, without the job filter.
alter policy devices_select on public.devices using (
  ((select private.is_office()) or private.can_see_site(property_id))
  and ((property_id is null) or (property_id not in (select private.trashed('site')))));

-- What estimates_select hides, for the definer functions behind a proposal link (they skip the row rules).
create function private.estimate_hidden(p_id uuid) returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.estimates e where e.id = p_id
    and e.id not in (select private.trashed('estimate'))
    and (e.customer_id is null or e.customer_id not in (select private.trashed('customer')))
    and (e.property_id is null or e.property_id not in (select private.trashed('site')))
    and (e.parent_estimate_id is null or e.parent_estimate_id not in (select private.trashed('estimate')))
    and (e.change_order_job_id is null or e.change_order_job_id not in (select private.trashed('job'))))
$$;
revoke all on function private.estimate_hidden(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_proposal_by_token(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'snapshot', p.snapshot,
    'superseded', not exists (select 1 from public.estimates e where e.current_version_id = p.version_id))
  from public.proposals p
  where p.token = p_token and p.sent_at is not null
    and exists (select 1 from public.estimate_versions v where v.id = p.version_id and v.locked_at is not null
                and not private.estimate_hidden(v.estimate_id))
$function$;

CREATE OR REPLACE FUNCTION public.sign_proposal(p_token text, p_signer_name text, p_signer_title text, p_signer_company text, p_alternate_ids uuid[], p_typed boolean, p_signature_path text, p_ip text, p_user_agent text, p_signed_at timestamp with time zone, p_snapshot_sha256 text, p_signed_pdf_path text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_proposal public.proposals;
  v_estimate public.estimates;
  v_id uuid;
  v_sha text;
begin
  if p_token is null or length(p_token) < 40 then raise exception 'proposal not found'; end if;
  select p.* into v_proposal from public.proposals p
    where p.token = p_token and p.sent_at is not null
      and exists (select 1 from public.estimate_versions v where v.id = p.version_id and v.locked_at is not null
                  and not private.estimate_hidden(v.estimate_id));
  if not found then raise exception 'proposal not found'; end if;
  -- the estimate row lock serialises this with Revise, Accept and the status menu
  select e.* into v_estimate from public.estimates e join public.estimate_versions v on v.estimate_id = e.id
    where v.id = v_proposal.version_id for update of e;
  if v_estimate.current_version_id is distinct from v_proposal.version_id then raise exception 'proposal was revised'; end if;
  if v_estimate.is_project then raise exception 'a project proposal is not signed online'; end if;
  if v_estimate.status not in ('sent', 'viewed') then raise exception 'proposal is not open'; end if;
  if exists (select 1 from public.proposal_signatures where proposal_id = v_proposal.id) then
    raise exception 'proposal is already signed';
  end if;

  if p_signer_name is null or btrim(p_signer_name) = '' then raise exception 'name is required'; end if;
  if length(p_signer_name) > 200 or length(coalesce(p_signer_title, '')) > 200 or length(coalesce(p_signer_company, '')) > 200
     or length(coalesce(p_ip, '')) > 100 or length(coalesce(p_user_agent, '')) > 1000
     or cardinality(coalesce(p_alternate_ids, '{}')) > 100 then
    raise exception 'too long';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_alternate_ids, '{}')) a(id)
    where not exists (select 1 from public.estimate_sections s where s.id = a.id and s.version_id = v_proposal.version_id and s.is_alternate)
       or not exists (select 1 from jsonb_array_elements(v_proposal.snapshot -> 'alternates') x where x ->> 'id' = a.id::text)
  ) then
    raise exception 'not an alternate of this proposal';
  end if;
  if p_typed is null or p_typed <> (p_signature_path is null) then raise exception 'signature is required'; end if;
  if not p_typed and not exists (select 1 from storage.objects o where o.bucket_id = 'proposal-signatures' and o.name = p_signature_path
                                   and split_part(p_signature_path, '/', 1) = v_proposal.id::text) then
    raise exception 'signature is required';
  end if;
  if p_signed_pdf_path is not distinct from p_signature_path
     or not exists (select 1 from storage.objects o where o.bucket_id = 'proposal-signatures' and o.name = p_signed_pdf_path
                      and split_part(p_signed_pdf_path, '/', 1) = v_proposal.id::text) then
    raise exception 'the signed copy is not stored';
  end if;
  v_sha := encode(sha256(convert_to(v_proposal.snapshot::text, 'UTF8')), 'hex');
  -- the copy was rendered moments ago, by this route, from this snapshot
  if p_snapshot_sha256 is distinct from v_sha or p_signed_at is null
     or p_signed_at not between now() - interval '5 minutes' and now() + interval '1 minute' then
    raise exception 'the signed copy does not match the proposal';
  end if;

  insert into public.proposal_signatures (proposal_id, proposal_number, signer_name, signer_title, signer_company,
      signature_path, signed_pdf_path, typed, accepted_alternate_ids, ip, user_agent, snapshot_sha256, signed_at)
    values (v_proposal.id, coalesce(v_proposal.snapshot ->> 'number', ''), btrim(p_signer_name), btrim(coalesce(p_signer_title, '')),
      btrim(coalesce(p_signer_company, '')), p_signature_path, p_signed_pdf_path, p_typed,
      (select coalesce(array_agg(distinct a), '{}') from unnest(coalesce(p_alternate_ids, '{}')) a),
      coalesce(p_ip, ''), coalesce(p_user_agent, ''), v_sha, p_signed_at)
    returning id into v_id;
  insert into public.notifications (recipient_id, kind, proposal_signature_id)
    select p.id, 'proposal_signed', v_id from public.profiles p
    where p.role = 'office';
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.mark_proposal_viewed(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_version uuid;
  v_phases uuid[];
begin
  update public.proposals set view_count = view_count + 1, first_viewed_at = coalesce(first_viewed_at, now())
    where token = p_token and sent_at is not null
      and exists (select 1 from public.estimate_versions v where v.id = version_id and v.locked_at is not null
                  and not private.estimate_hidden(v.estimate_id))
    returning version_id, phase_ids into v_version, v_phases;
  if v_version is null then return; end if;
  -- a view only ever moves Sent to Viewed, and only on the current version
  update public.estimates set status = 'viewed' where current_version_id = v_version and status = 'sent';
  if found then
    update public.estimates set status = 'viewed' where id = any(v_phases) and status = 'sent';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.trash_list()
 RETURNS TABLE(kind text, record_id uuid, label text, deleted_by uuid, deleted_by_name text, deleted_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.kind, t.record_id, t.label, t.deleted_by, p.full_name, t.deleted_at
    from private.trash t left join public.profiles p on p.id = t.deleted_by
   where private.is_office() or (select auth.role()) = 'service_role'   -- the reminder run skips trashed estimates
   order by t.deleted_at desc
$function$;

CREATE OR REPLACE FUNCTION public.import_meeting_report(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  team constant text := 'ops@acme-lv.test';
  v_report uuid;
  v_file_base text;
  v_other text;
  v_item jsonb;
  v_owners jsonb;
  v_new int := 0;
  v_updated int := 0;
  v_inserted boolean;
  v_new_ids text[] := '{}';
  v_matched int;
  v_missing text[];
  i int := 0;
begin
  if not (private.is_office() or private.is_supervisor()) then raise exception 'only the office and supervisors upload meeting reports' using errcode = '42501'; end if;
  if p->>'schema' is distinct from 'alv-lve-actions/v1' then raise exception 'not an LVE action list (alv-lve-actions/v1)' using errcode = '22023'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' then raise exception 'the file has no items list' using errcode = '22023'; end if;
  if coalesce(btrim(p->'source'->>'file'), '') = '' then raise exception 'the file does not name its report' using errcode = '22023'; end if;
  v_file_base := regexp_replace(btrim(p->'source'->>'file'), '\.pdf$', '', 'i');
  for v_item in select * from jsonb_array_elements(p->'items') loop
    i := i + 1;
    if coalesce(btrim(v_item->>'id'), '') = '' or coalesce(btrim(v_item->>'title'), '') = '' then
      raise exception 'item % has no id or title', i using errcode = '22023';
    end if;
    -- an id another report already uses would overwrite that report's item and leave it there
    select r.file_base into v_other from public.meeting_action_items a join public.meeting_reports r on r.id = a.report_id
      where a.id = btrim(v_item->>'id') and r.file_base <> v_file_base;
    if found then
      raise exception 'item % already belongs to another report (%)', btrim(v_item->>'id'), v_other using errcode = '22023';
    end if;
  end loop;

  -- a re-upload of a report in the Trash brings it back, or its items would land out of sight
  delete from private.trash t using public.meeting_reports m
   where t.kind = 'meeting_report' and t.record_id = m.id and m.file_base = v_file_base;

  insert into public.meeting_reports as r (file_base, report, report_type, report_date, generated_at, uploaded_by)
  values (v_file_base, coalesce(p->'source'->>'report', ''),
    coalesce(p->'source'->>'reportType', ''), nullif(p->'source'->>'reportDate', '')::date, nullif(p->>'generatedAt', '')::timestamptz, auth.uid())
  on conflict (file_base) do update set report = excluded.report, report_type = excluded.report_type, report_date = excluded.report_date,
    generated_at = excluded.generated_at, uploaded_by = excluded.uploaded_by, uploaded_at = now()
  returning id into v_report;

  i := 0;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    insert into public.meeting_action_items as a (id, report_id, title, due, due_text, site, client, priority, position)
    values (btrim(v_item->>'id'), v_report, btrim(v_item->>'title'), nullif(v_item->>'due', '')::date, v_item->>'dueText', v_item->>'site',
      v_item->>'client', nullif(v_item->>'priority', ''), i)
    -- only what the report owns; status and the tick stay LVE's
    on conflict (id) do update set title = excluded.title, due = excluded.due, due_text = excluded.due_text, priority = excluded.priority
    returning (xmax = 0) into v_inserted;
    if v_inserted then v_new := v_new + 1; v_new_ids := v_new_ids || btrim(v_item->>'id'); else v_updated := v_updated + 1; end if;

    v_owners := case when jsonb_typeof(v_item->'owners') = 'array' and jsonb_array_length(v_item->'owners') > 0 then v_item->'owners'
                     when jsonb_typeof(v_item->'owner') = 'object' then jsonb_build_array(v_item->'owner') else '[]'::jsonb end;
    delete from public.meeting_action_owners where item_id = btrim(v_item->>'id');
    insert into public.meeting_action_owners (item_id, position, name, email, org)
      select btrim(v_item->>'id'), o.n - 1, coalesce(o.v->>'name', ''), nullif(btrim(o.v->>'email'), ''), o.v->>'org'
      from jsonb_array_elements(v_owners) with ordinality o(v, n);
    i := i + 1;
  end loop;

  -- match logins by email (everywhere: also picks up people who got a login since an older report), then tell the ALV
  -- owners of new open items, never the uploader, never for a team item
  insert into public.notifications (recipient_id, kind, action_item_id)
  select distinct l.user_id, 'action_item'::public.notification_kind, l.item_id from private.link_action_owners() l
  join public.meeting_action_items a on a.id = l.item_id
  where l.item_id = any (v_new_ids) and a.status = 'open' and l.org = 'ALV' and l.user_id <> auth.uid()
    and not exists (select 1 from public.meeting_action_owners f where f.item_id = l.item_id and f.position = 0 and lower(f.email) = team);

  -- the report's ALV people who have a login
  select count(distinct o.user_id) into v_matched from public.meeting_action_owners o join public.meeting_action_items a on a.id = o.item_id
  where a.report_id = v_report and o.user_id is not null;

  select coalesce(array_agg(distinct o.name order by o.name), '{}') into v_missing
  from public.meeting_action_owners o join public.meeting_action_items a on a.id = o.item_id
  where a.report_id = v_report and o.user_id is null and o.org = 'ALV' and lower(coalesce(o.email, '')) <> team;

  return jsonb_build_object('report_id', v_report, 'new', v_new, 'updated', v_updated, 'matched', v_matched, 'missing', to_jsonb(v_missing));
end $function$;
