-- RFI upgrade (spec 2026-12-05-lve-rfi-upgrade-design.md): answers checked against each question's kind, and
-- office-only RFI templates. Nothing already sent changes: a question with no kind is 'many', an answer without
-- value is still valid.

-- Answering, as in 20261201240000, plus: an answer may carry value (a string); 'one' takes at most one tick;
-- 'date', 'number' and 'text' take no ticks; value is a real YYYY-MM-DD date for 'date', a plain decimal of at most
-- 12 characters for 'number', and empty otherwise.
create or replace function public.answer_rfi(p_token text, p_answers jsonb, p_name text, p_email text, p_ip text, p_user_agent text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_snapshot jsonb;
  v_key text;
  v_answer jsonb;
  v_question jsonb;
  v_id uuid;
  v_kind text;
  v_value text;
begin
  select r.snapshot into v_snapshot from public.rfis r where r.token = p_token and r.status = 'sent';
  if not found then raise exception 'rfi is not open'; end if;

  if jsonb_typeof(p_answers) is distinct from 'object' then raise exception 'answers are not valid'; end if;
  for v_key, v_answer in select key, value from jsonb_each(p_answers) loop
    select q into v_question
      from jsonb_array_elements(case when jsonb_typeof(v_snapshot -> 'sections') = 'array' then v_snapshot -> 'sections' else '[]' end) s,
           jsonb_array_elements(case when jsonb_typeof(s -> 'questions') = 'array' then s -> 'questions' else '[]' end) q
      where q ->> 'id' = v_key
      limit 1;
    if not found then raise exception 'not a question of this RFI'; end if;
    if jsonb_typeof(v_answer) is distinct from 'object' or v_answer - 'choices' - 'text' - 'value' <> '{}'
       or (v_answer ? 'value' and jsonb_typeof(v_answer -> 'value') is distinct from 'string')
       or jsonb_typeof(v_answer -> 'choices') is distinct from 'array' or jsonb_typeof(v_answer -> 'text') is distinct from 'string' then
      raise exception 'answer is not valid';
    end if;
    -- the question's kind; none (sent before kinds) or unknown is many
    v_kind := case when v_question ->> 'kind' in ('one', 'many', 'date', 'number', 'text') then v_question ->> 'kind' else 'many' end;
    v_value := coalesce(v_answer ->> 'value', '');
    if (v_kind = 'one' and jsonb_array_length(v_answer -> 'choices') > 1)
       or (v_kind in ('date', 'number', 'text') and jsonb_array_length(v_answer -> 'choices') > 0)
       or (v_kind in ('one', 'many', 'text') and v_value <> '') then
      raise exception 'answer does not fit the question';
    end if;
    if v_kind = 'date' and v_value <> '' then
      if v_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'date is not valid'; end if;
      begin
        perform v_value::date;   -- 2026-02-30 fails the cast
      exception when others then
        raise exception 'date is not valid';
      end;
    end if;
    if v_kind = 'number' and v_value <> '' and (v_value !~ '^-?[0-9]+(\.[0-9]+)?$' or length(v_value) > 12) then
      raise exception 'number is not valid';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_answer -> 'choices') c
      where case when jsonb_typeof(c) = 'number'
                 then c::numeric <> trunc(c::numeric) or c::numeric < 0
                      or c::numeric >= case when jsonb_typeof(v_question -> 'choices') = 'array'
                                            then jsonb_array_length(v_question -> 'choices') else 0 end
                 else true end
    ) then
      raise exception 'choice is out of range';
    end if;
    if length(v_answer ->> 'text') > 4000 then raise exception 'response is too long'; end if;
  end loop;
  if p_name is null or btrim(p_name) = '' then raise exception 'name is required'; end if;
  if p_email is null or btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email is not valid'; end if;
  if length(btrim(p_name)) > 200 or length(btrim(p_email)) > 320
     or length(coalesce(p_ip, '')) > 100 or length(coalesce(p_user_agent, '')) > 1000 then
    raise exception 'too long';
  end if;

  update public.rfis set status = 'answered', answers = p_answers, answered_name = btrim(p_name),
      answered_email = btrim(p_email), answered_at = now(), answered_ip = coalesce(p_ip, ''),
      answered_user_agent = coalesce(p_user_agent, '')
    where token = p_token and status = 'sent'
    returning id into v_id;
  if v_id is null then raise exception 'rfi is not open'; end if;   -- answered by a racing call
  insert into public.notifications (recipient_id, kind, rfi_id)
    select p.id, 'rfi_answered', v_id from public.profiles p
    where p.role = 'office';
  return v_id;
end $$;
revoke all on function public.answer_rfi(text, jsonb, text, text, text, text) from public, anon, authenticated;
grant execute on function public.answer_rfi(text, jsonb, text, text, text, text) to service_role;

-- Whole-RFI templates: company-wide, office only. Contents change only by saving again from an RFI.
create table public.rfi_templates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid null default auth.uid() references public.profiles,
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  background text not null default '',
  responsibility text not null default '',
  sections jsonb not null default '[]' check (jsonb_typeof(sections) = 'array')   -- shape checked in the app
);
create unique index rfi_templates_name_idx on public.rfi_templates (lower(name));

alter table public.rfi_templates enable row level security;
create policy rfi_templates_select on public.rfi_templates for select to authenticated using (private.is_office());
create policy rfi_templates_insert on public.rfi_templates for insert to authenticated with check (private.is_office());
create policy rfi_templates_update on public.rfi_templates for update to authenticated
  using (private.is_office()) with check (private.is_office());
create policy rfi_templates_delete on public.rfi_templates for delete to authenticated using (private.is_office());
revoke all on public.rfi_templates from anon, authenticated;   -- R10
grant select, insert, update, delete on public.rfi_templates to authenticated;
