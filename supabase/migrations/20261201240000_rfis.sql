-- RFIs (spec 2026-12-04-lve-rfis-design.md). The office writes a Request for Information on an estimate or a job,
-- sends it (which numbers it ALV-RFI-<customer code>-<NNN> and freezes a snapshot), and the customer answers it once
-- through a link. Office only; nothing changes after send but the views and the one answer.

-- The customer's RFI code. Upper-case letters and digits, one customer each.
alter table public.customers add column rfi_code text null check (rfi_code ~ '^[A-Z0-9]{2,12}$');
create unique index customers_rfi_code_idx on public.customers (upper(rfi_code));

create type public.rfi_status as enum ('draft', 'sent', 'answered');
create type public.rfi_impact as enum ('yes', 'no', 'tbd');

create table public.rfis (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references public.profiles,
  estimate_id uuid null references public.estimates on delete restrict,   -- "Delete its RFIs first"
  job_id uuid null references public.jobs on delete restrict,
  customer_id uuid not null references public.customers,                 -- copied from the estimate or job
  number text null unique,                                                -- set at send
  seq int null,                                                           -- per customer, set at send
  to_text text not null default '',
  from_text text not null default '',
  contact_text text not null default '',
  project_text text not null default '',
  site_text text not null default '',
  job_no_text text not null default '',
  subject text not null default '',
  response_needed_by date null,
  cost_impact public.rfi_impact null,
  schedule_impact public.rfi_impact null,
  background text not null default '',
  responsibility text not null default '',
  sections jsonb not null default '[]' check (jsonb_typeof(sections) = 'array'),   -- shape checked in the app
  status public.rfi_status not null default 'draft',
  token text null unique,
  snapshot jsonb null,                                                    -- what the customer sees; never changes
  sent_at timestamptz null,
  first_viewed_at timestamptz null,
  view_count int not null default 0,
  answers jsonb null,                                                     -- {questionId: {choices: int[], text}}
  answered_name text null,
  answered_email text null,
  answered_at timestamptz null,
  answered_ip text null,
  answered_user_agent text null,
  constraint rfis_estimate_or_job check ((estimate_id is null) <> (job_id is null))
);
create index rfis_estimate_idx on public.rfis (estimate_id);
create index rfis_job_idx on public.rfis (job_id);

alter table public.rfis enable row level security;
create policy rfis_select on public.rfis for select to authenticated using (private.is_office());
create policy rfis_insert on public.rfis for insert to authenticated with check (private.is_office() and status = 'draft');
-- only drafts change by hand; send_rfi and answer_rfi move the status
create policy rfis_update on public.rfis for update to authenticated
  using (private.is_office() and status = 'draft') with check (private.is_office() and status = 'draft');
create policy rfis_delete on public.rfis for delete to authenticated using (private.is_office() and status = 'draft');
revoke all on public.rfis from anon, authenticated;   -- R10
grant select, insert, update, delete on public.rfis to authenticated;

-- A code issued on an RFI stays with its customer: another customer can never take it, so numbers never repeat.
-- Invoker: only the office writes customers, and the office reads every RFI.
create function private.customers_rfi_code_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.rfi_code is not null and exists (
    select 1 from public.rfis r
    where r.customer_id <> new.id and r.number like 'ALV-RFI-' || upper(new.rfi_code) || '-%'   -- codes hold no wildcards
  ) then
    raise exception 'code already used on an RFI' using errcode = '23505';
  end if;
  return new;
end $$;
revoke execute on function private.customers_rfi_code_guard() from public, anon;
create trigger customers_rfi_code_guard before insert or update of rfi_code on public.customers
  for each row execute function private.customers_rfi_code_guard();

-- Send: number the draft, freeze the snapshot the app built, open the link. Definer because a sent row is outside
-- the update policy; checks the office itself. The customer row lock serialises numbering per customer.
create function public.send_rfi(p_rfi uuid, p_token text, p_snapshot jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.rfi_status;
  v_customer uuid;
  v_code text;
  v_seq int;
  v_number text;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if p_token is null or length(p_token) < 40 then raise exception 'token is too short'; end if;
  if jsonb_typeof(p_snapshot) is distinct from 'object' then raise exception 'snapshot is required'; end if;
  select r.status, r.customer_id, c.rfi_code into v_status, v_customer, v_code
    from public.rfis r join public.customers c on c.id = r.customer_id
    where r.id = p_rfi
    for update;
  if not found then raise exception 'rfi not found'; end if;
  if v_status <> 'draft' then raise exception 'rfi is not a draft'; end if;
  if v_code is null then raise exception 'customer has no RFI code'; end if;

  v_seq := coalesce((select max(seq) from public.rfis where customer_id = v_customer), 0) + 1;
  v_number := 'ALV-RFI-' || v_code || '-' || lpad(v_seq::text, greatest(3, length(v_seq::text)), '0');
  -- only possible when a number was made by hand: the office picks another code
  if exists (select 1 from public.rfis where number = v_number) then raise exception 'RFI number already used'; end if;

  update public.rfis set seq = v_seq, number = v_number, token = p_token, sent_at = now(), status = 'sent',
      snapshot = p_snapshot || jsonb_build_object('number', v_number,
                                                  'issued', to_char(now() at time zone 'America/Phoenix', 'YYYY-MM-DD'))
    where id = p_rfi;
  return v_number;
end $$;
revoke execute on function public.send_rfi(uuid, text, jsonb) from public, anon;
grant execute on function public.send_rfi(uuid, text, jsonb) to authenticated;

-- The customer's link, not logged in: read the snapshot and answer, record a view. Both match only a sent or
-- answered RFI, so whatever the public can reach is frozen; a token written on a draft is never served.
create function public.get_rfi_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('snapshot', r.snapshot, 'status', r.status, 'answers', r.answers,
                            'answered_name', r.answered_name, 'answered_at', r.answered_at)
  from public.rfis r
  where r.token = p_token and r.status in ('sent', 'answered')
$$;

create function public.mark_rfi_viewed(p_token text) returns void
language sql security definer set search_path = '' as $$
  update public.rfis set view_count = view_count + 1, first_viewed_at = coalesce(first_viewed_at, now())
    where token = p_token and status in ('sent', 'answered')
$$;

revoke execute on function public.get_rfi_by_token(text), public.mark_rfi_viewed(text) from public;
grant execute on function public.get_rfi_by_token(text), public.mark_rfi_viewed(text) to anon, authenticated;

-- "<number> answered by <name>" in the bell: a notice to each office user, linking the RFI. No actor, like
-- proposal_signed (stamp_actor writes a null actor when there is no user).
alter type public.notification_kind add value 'rfi_answered';
alter table public.notifications add column rfi_id uuid null references public.rfis on delete cascade;

-- Answering. Definer because the customer is anonymous, but executable only by the service role: the server route
-- reads the IP and device from the request itself. Every answer is to a question of the snapshot, with choices in
-- range; an RFI is answered once.
create function public.answer_rfi(p_token text, p_answers jsonb, p_name text, p_email text, p_ip text, p_user_agent text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_snapshot jsonb;
  v_key text;
  v_answer jsonb;
  v_question jsonb;
  v_id uuid;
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
    if jsonb_typeof(v_answer) is distinct from 'object' or v_answer - 'choices' - 'text' <> '{}'
       or jsonb_typeof(v_answer -> 'choices') is distinct from 'array' or jsonb_typeof(v_answer -> 'text') is distinct from 'string' then
      raise exception 'answer is not valid';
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
