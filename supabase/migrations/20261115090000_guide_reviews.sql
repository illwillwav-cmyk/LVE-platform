-- Stage 4: talk on a guide. Anyone asks for a review of a published guide (the guide shows Under review to everyone
-- while one is open) and the office or a supervisor closes it with a reply the requester hears; anyone says whether a
-- version helped. Tech tables: NO price, cost or total column, ever, and no dollar figure in any text.

create type public.guide_review_reason as enum ('out_of_date', 'step_wrong', 'missing_step', 'unsafe', 'other');
create type public.guide_review_status as enum ('open', 'updated', 'no_change');

create table public.guide_reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  reason public.guide_review_reason not null,
  body text not null default '' check (body !~ '\$\s*[0-9]'),
  status public.guide_review_status not null default 'open',
  reply text not null default '' check (reply !~ '\$\s*[0-9]'),
  closed_at timestamptz null,
  closed_by_name text not null default '',
  constraint guide_reviews_other_says_why check (reason <> 'other' or btrim(body) <> ''),
  constraint guide_reviews_closed check ((status = 'open') = (closed_at is null) and (status = 'open' or btrim(reply) <> ''))
);
create index guide_reviews_open_idx on public.guide_reviews (guide_id) where status = 'open';

create table public.guide_feedback (
  revision_id uuid not null,
  guide_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  helpful boolean not null,
  created_at timestamptz not null default now(),
  primary key (revision_id, user_id),
  foreign key (revision_id, guide_id) references public.guide_revisions (id, guide_id) on delete cascade
);
create index guide_feedback_guide_id_idx on public.guide_feedback (guide_id);

-- a review request's photo hangs on the request, not on a version
alter table public.guide_files add column review_id uuid null references public.guide_reviews on delete cascade,
  drop constraint guide_files_parent,
  add constraint guide_files_parent check (num_nonnulls(revision_id, review_id) = 1);
create index guide_files_review_id_idx on public.guide_files (review_id) where review_id is not null;

alter table public.notifications add column guide_review_id uuid null references public.guide_reviews on delete cascade;

create trigger guide_reviews_stamp_author before insert on public.guide_reviews
  for each row execute function private.stamp_author();

-- Closed once, by a lead; only the answer changes. Stamps are the database's, never the client's.
create function private.guard_guide_review() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status <> 'open' then
    raise exception 'this review request is closed' using errcode = '42501';
  end if;
  if to_jsonb(new) - array['status', 'reply', 'closed_at', 'closed_by_name']
     is distinct from to_jsonb(old) - array['status', 'reply', 'closed_at', 'closed_by_name'] then
    raise exception 'a review request is not edited; it is closed' using errcode = '42501';
  end if;
  if new.status <> 'open' then
    new.closed_at := clock_timestamp();
    new.closed_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.closed_at := null;
    new.closed_by_name := '';
  end if;
  return new;
end $$;
revoke execute on function private.guard_guide_review() from public, anon;
create trigger guide_reviews_guard before update on public.guide_reviews
  for each row execute function private.guard_guide_review();

-- A request tells the leads; its answer tells the requester (not a lead answering their own). Each notice also links
-- the version live at the time, which everyone may read, so the bell can name the guide.
create function private.notify_guide_review() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_live uuid := (select published_revision_id from public.guides where id = new.guide_id);
begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.notifications (to_leads, kind, guide_id, guide_revision_id, guide_review_id)
      values (true, 'guide_review_requested', new.guide_id, v_live, new.id);
  elsif old.status = 'open' and new.status <> 'open' and new.author_id <> auth.uid() then
    insert into public.notifications (recipient_id, kind, detail, guide_id, guide_revision_id, guide_review_id)
      values (new.author_id, 'guide_review_closed', new.status::text, new.guide_id, v_live, new.id);
  end if;
  return null;
end $$;
revoke execute on function private.notify_guide_review() from public, anon;
create trigger guide_reviews_notify after insert or update of status on public.guide_reviews
  for each row execute function private.notify_guide_review();

alter table public.guide_reviews enable row level security;
-- everyone signed in: the guide says Under review to all
create policy guide_reviews_select on public.guide_reviews for select to authenticated using (true);
create policy guide_reviews_insert on public.guide_reviews for insert to authenticated with check (
  author_id = auth.uid() and status = 'open' and reply = '' and closed_at is null
  and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id is not null));
create policy guide_reviews_update on public.guide_reviews for update to authenticated
  using (private.is_office() or private.is_supervisor()) with check (private.is_office() or private.is_supervisor());

alter table public.guide_feedback enable row level security;
create policy guide_feedback_select on public.guide_feedback for select to authenticated
  using (user_id = auth.uid() or private.is_office() or private.is_supervisor());
create policy guide_feedback_insert on public.guide_feedback for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.guide_revisions r where r.id = revision_id and r.status = 'published'));
create policy guide_feedback_update on public.guide_feedback for update to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.guide_revisions r where r.id = revision_id and r.status = 'published'));
create policy guide_feedback_delete on public.guide_feedback for delete to authenticated using (user_id = auth.uid());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.guide_reviews, public.guide_feedback from anon, authenticated;
grant select, insert, update on public.guide_reviews to authenticated;
grant select, insert, update, delete on public.guide_feedback to authenticated;

-- guide_files: a review's photo is seen by everyone (as the review is) and added by the review's author
drop policy guide_files_select on public.guide_files;
create policy guide_files_select on public.guide_files for select to authenticated using (
  exists (select 1 from public.guide_revisions r where r.id = revision_id)
  or exists (select 1 from public.guide_reviews v where v.id = review_id));
create policy guide_files_insert_review on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and step_id is null and storage_path like 'guides/' || guide_id::text || '/%'
  and exists (select 1 from public.guide_reviews v where v.id = review_id and v.guide_id = guide_files.guide_id
              and v.author_id = auth.uid()));

-- Task 14's policy, plus: anyone announces their own review request to the leads
drop policy notifications_insert on public.notifications;
create policy notifications_insert on public.notifications for insert to authenticated with check (
  actor_id = auth.uid() and (private.is_office() or private.is_supervisor()
    or (to_leads and kind = 'roadblock_raised'
        and exists (select 1 from public.roadblocks r where r.id = roadblock_id and r.author_id = auth.uid()))
    or (to_leads and kind = 'guide_submitted'
        and exists (select 1 from public.guide_revisions g
                    where g.id = guide_revision_id and g.guide_id = notifications.guide_id and g.author_id = auth.uid() and g.status = 'submitted'))
    or (to_leads and kind = 'guide_review_requested'
        and exists (select 1 from public.guide_reviews v
                    where v.id = guide_review_id and v.guide_id = notifications.guide_id and v.author_id = auth.uid()))));
