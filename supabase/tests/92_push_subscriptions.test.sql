-- 20261209110000_push_subscriptions.sql: own-rows RLS, the endpoint-moves upsert, and a cursor no app user can read.
-- T = tech one, U = tech two. push_audience: O = office, P = office without bids, S = supervisor, B = office, removed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'

insert into auth.users (id, email) values (:'t', 'tech.one@acme-lv.test'), (:'u', 'tech.two@acme-lv.test');
insert into profiles (id, full_name, role) values (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech');

select is((select relrowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass), true, 'RLS on subscriptions');
select is((select relrowsecurity from pg_class where oid = 'public.push_cursor'::regclass), true, 'RLS on the cursor');
select is((select count(*) from public.push_cursor), 1::bigint, 'the cursor is seeded with one row');
select ok(not has_function_privilege('anon', 'public.save_push_subscription(text, text, text)', 'execute'), 'anon cannot save a subscription');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok($$insert into push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/t1', 'k1', 'a1')$$, 'T inserts own row');
select throws_ok($$insert into push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-00000000000c', 'https://fcm.googleapis.com/fcm/send/x', 'k', 'a')$$, '42501', null, 'T cannot insert a row for U');
select throws_ok($$select count(*) from push_cursor$$, '42501', null, 'authenticated cannot read the cursor');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select lives_ok($$select save_push_subscription('https://fcm.googleapis.com/fcm/send/u1', 'k2', 'a2')$$, 'U saves a subscription');
select is((select count(*) from push_subscriptions), 1::bigint, 'U sees only own rows');
select is_empty($$delete from push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/t1' returning 1$$, 'U cannot delete T''s row');

-- T signs in on U's device: the endpoint moves to T, no duplicate
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select save_push_subscription('https://fcm.googleapis.com/fcm/send/u1', 'k3', 'a3');
select is((select count(*) from push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/u1' and user_id = '00000000-0000-0000-0000-00000000000b' and p256dh = 'k3'), 1::bigint, 'U''s endpoint re-saved by T moves to T, one row');

select throws_ok($$select save_push_subscription('', 'k', 'a')$$, '23514', null, 'a blank endpoint is refused');
select throws_ok($$select save_push_subscription('https://evil.example.com/fcm.googleapis.com/x', 'k', 'a')$$, '23514', null, 'a host that is not a push service is refused');
select throws_ok($$select save_push_subscription('http://fcm.googleapis.com/fcm/send/x', 'k', 'a')$$, '23514', null, 'plain http is refused');
select lives_ok($$select save_push_subscription('https://web.push.apple.com/abc', 'k', 'a'), save_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/abc', 'k', 'a'),
  save_push_subscription('https://wns2-par02p.notify.windows.com/w/?token=abc', 'k', 'a')$$, 'Apple, Mozilla and Windows push hosts are accepted');
select results_eq($$delete from push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/u1' returning 1$$, $$values (1)$$, 'T deletes own row');

set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$select save_push_subscription('https://fcm.googleapis.com/fcm/send/n', 'k', 'a')$$, 'P0001', 'sign in first', 'no user, no save');

reset role;

-- push_audience: as the service role only
select ok(not has_function_privilege('anon', 'public.push_audience(uuid[])', 'execute'), 'anon cannot run push_audience');
select ok(not has_function_privilege('authenticated', 'public.push_audience(uuid[])', 'execute'), 'authenticated cannot run push_audience');
select ok(has_function_privilege('service_role', 'public.push_audience(uuid[])', 'execute'), 'the service role runs push_audience');
-- it evaluates roadblocks_select with can_see_job as private.sees_job (see the migration): if either changes, revisit push_audience
select is(pg_get_functiondef('private.sees_job(uuid)'::regprocedure), $def$CREATE OR REPLACE FUNCTION private.sees_job(p_job_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.jobs j where j.id = p_job_id
                 and j.id not in (select private.trashed('job'))
                 and (private.is_office() or (j.status = 'active' and private.is_supervisor())
                      or (j.status <> 'cancelled' and private.is_on_job(j.id))))
$function$
$def$, 'sees_job is what push_audience calls for can_see_job');
select is((select qual from pg_policies where tablename = 'roadblocks' and policyname = 'roadblocks_select'),
  '((( SELECT private.is_office() AS is_office) OR (private.can_see_job(job_id) AND ((kind = ''problem''::roadblock_kind) OR (author_id = auth.uid()))) OR private.leads_job(job_id)) AND ((job_id IS NULL) OR (NOT (job_id IN ( SELECT private.trashed(''job''::text) AS trashed)))))',
  'roadblocks_select is what push_audience evaluates');

\set o '00000000-0000-0000-0000-0000000000a1'
\set p '00000000-0000-0000-0000-0000000000a2'
\set s '00000000-0000-0000-0000-0000000000a3'
\set b '00000000-0000-0000-0000-0000000000a4'
\set j '00000000-0000-0000-0000-0000000000f1'
\set m '00000000-0000-0000-0000-0000000000f2'
insert into auth.users (id, email, banned_until) values (:'o', 'o@example.test', null), (:'p', 'p@example.test', null),
  (:'s', 's@example.test', null), (:'b', 'b@example.test', now() + interval '1 hour');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'p', 'P', 'office'), (:'s', 'S', 'supervisor'), (:'b', 'B', 'office');
insert into person_permissions (user_id, perm, allowed) values (:'p', 'money.sell', false);
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
-- J is active (S leads it); M is complete, S is crew on it (sees its problems, not others' material roadblocks)
insert into jobs (id, job_number, customer_id, status) values (:'j', 990001, '00000000-0000-0000-0000-0000000000c1', 'active'),
  (:'m', 990002, '00000000-0000-0000-0000-0000000000c1', 'active');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'m', k::closeout_check, true, 'n/a' from unnest(array['as_builts', 'test_aim', 'walkthrough']) k;
update jobs set status = 'complete', warranty_start = current_date where id = :'m';
insert into tasks (job_id, title) values (:'m', 'Label racks') returning id as mt \gset
insert into task_assignees (task_id, job_id, user_id) values (:'mt', :'m', :'s');
insert into material_requests (job_id, author_id, description, quantity) values (:'j', :'t', 'Cat6', 1) returning id as mr1 \gset
insert into material_requests (job_id, author_id, description, quantity) values (:'m', :'t', 'Cat6', 1) returning id as mr2 \gset
insert into roadblocks (job_id, author_id, kind, material_request_id, reason) values (:'j', :'t', 'material', :'mr1', 'Out') returning id as jmat \gset
insert into roadblocks (job_id, author_id, kind, material_request_id, reason) values (:'m', :'t', 'material', :'mr2', 'Out') returning id as mmat \gset
insert into roadblocks (job_id, author_id, reason) values (:'m', :'t', 'Asbestos') returning id as mprob \gset

set local role service_role;
create temp table aud on commit drop as select * from push_audience(array[:'jmat', :'mmat', :'mprob']::uuid[]);
select is((select sees_bids from aud where id = :'o'), true, 'office with all money permissions sees bids');
select is((select sees_bids from aud where id = :'p'), false, 'office without sell does not see bids');
select is((select sees_bids from aud where id = :'s'), false, 'a supervisor does not see bids');
select is((select cardinality(roadblocks) from aud where id = :'o'), 3, 'office sees every roadblock');
select is((select array(select unnest(roadblocks) order by 1) from aud where id = :'s'), array(select unnest(array[:'jmat', :'mprob']::uuid[]) order by 1),
  'a supervisor sees the roadblocks of the job they lead, and only problems on a job they are crew on');
select is((select roadblocks from aud where id = :'t'), '{}'::uuid[], 'a tech is not checked for roadblocks');
select ok(not exists (select 1 from aud where id = :'b'), 'a removed (banned) person is left out');
select ok(exists (select 1 from aud where id = :'u' and role = 'tech'), 'techs are in the audience (for their own notices)');

-- the office trashes J: S still leads it, but its roadblock is no longer in S's list
reset role;
set local role authenticated;
select trash_record('job', :'j');
set local role service_role;
select is((select roadblocks from push_audience(array[:'jmat']::uuid[]) where id = :'s'), '{}'::uuid[], 'a trashed job''s roadblock is not pushed to the supervisor who leads it');

select * from finish();
rollback;
