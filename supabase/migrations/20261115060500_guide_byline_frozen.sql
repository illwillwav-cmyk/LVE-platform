-- A version's byline, id and birth time are the database's: the author of a draft could otherwise rewrite author_name.
-- Same guard as 20261115060000_guides.sql, with those three columns frozen first.
create or replace function private.guard_guide_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_lead boolean := private.is_office() or private.is_supervisor();
  v_author boolean := old.author_id = auth.uid();
  v_stamps text[] := array['status', 'submitted_at', 'decided_at', 'decided_by_name', 'decision_note', 'published_at'];
  v_same_content boolean := (to_jsonb(new) - v_stamps) = (to_jsonb(old) - v_stamps);
  v_decision boolean := false;
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.author_name := old.author_name;
  new.submitted_at := old.submitted_at;
  new.decided_at := old.decided_at;
  new.decided_by_name := old.decided_by_name;
  new.published_at := old.published_at;

  if v_author and old.status in ('draft', 'sent_back')
     and new.guide_id = old.guide_id and new.author_id = old.author_id
     and new.base_revision_id is not distinct from old.base_revision_id
     and (new.status = old.status or new.status = 'submitted' or (new.status = 'published' and v_lead)) then
    if new.status = 'submitted' then
      new.submitted_at := clock_timestamp();
    elsif new.status = 'published' then
      v_decision := true;
    end if;
  elsif v_author and old.status = 'submitted' and v_same_content and new.status = 'draft' then
    null;   -- withdrawn, to keep editing
  elsif v_lead and old.status = 'submitted' and v_same_content and new.status in ('published', 'sent_back', 'declined') then
    v_decision := true;
  elsif v_lead and old.status = 'published' and v_same_content and new.status = 'superseded' then
    null;
  else
    raise exception 'this version of the guide cannot be changed' using errcode = '42501';
  end if;

  if v_decision then
    new.decided_at := clock_timestamp();
    new.decided_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    if new.status = 'published' then
      new.published_at := new.decided_at;
    end if;
  else
    new.decision_note := old.decision_note;
  end if;
  return new;
end $$;
