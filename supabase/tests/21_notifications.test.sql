begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- Notifications (Review Focus 5): written by triggers with the event, to the leads or to one person, holding codes and
-- never words; nobody hears of their own action, nobody reads a notice meant for others, nobody forges one.

-- fixtures, as postgres: O = office, S = supervisor, T and T2 = techs on job J, S2 = a supervisor who joins later
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set s2 '00000000-0000-0000-0000-00000000000e'
\set a '00000000-0000-0000-0000-0000000001a1'
\set b '00000000-0000-0000-0000-0000000001b1'
\set r1 '00000000-0000-0000-0000-0000000002a1'
\set r4 '00000000-0000-0000-0000-0000000002a4'
\set r_t2 '00000000-0000-0000-0000-0000000002b1'
\set m1 '00000000-0000-0000-0000-0000000003a1'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'),
  (:'s', 's@example.test'), (:'s2', 's2@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor'), (:'s2', 'S2', 'supervisor');
update profiles set created_at = now() + interval '1 second' where id = :'s2';
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');

-- as O: job J with task a (T) and b (T2)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('N1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'N1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb,
  '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
insert into tasks (id, job_id, title) values (:'a', :'j', 'Head end'), (:'b', :'j', 'Site walk');
insert into task_assignees (task_id, job_id, user_id) values (:'a', :'j', :'t'), (:'b', :'j', :'t2');

-- as T: report a roadblock on a
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select report_roadblock(:'r1', :'j', 'No power at the head end', :'a');
select is(unread_notification_count(), 0, 'nobody is told of their own action');
-- as O, S, T2, S2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(unread_notification_count(), 1, 'a roadblock reaches the office');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(unread_notification_count(), 1, 'and every supervisor');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is(unread_notification_count(), 0, 'but no other tech');
select is((select count(*)::int from notifications), 0, 'a tech reads no notice meant for the leads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is(unread_notification_count(), 0, 'and not someone who joined after it');
select is((select count(*)::int from notifications), 0, 'nor does it appear in their list');

-- as T: forging
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$insert into notifications (to_leads, kind) values (true, 'roadblock_raised')$$, '42501', null, 'a tech cannot invent a notice');
select throws_ok(format($$insert into notifications (recipient_id, kind) values (%L, 'request_status')$$, :'t2'), '42501', null, 'a tech cannot write to a person');
select throws_ok(format($$select report_roadblock(gen_random_uuid(), %L, '  ', %L)$$, :'j', :'a'), '23514', null, 'a roadblock with no reason is refused');
-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$insert into notifications (to_leads, kind, detail) values (true, 'roadblock_raised', 'Paid $50')$$, '23514', null, 'a notice holds codes, never words');
reset role;
select is((select count(*)::int from notifications), 1, 'a refused roadblock leaves no notice');

-- as T2: a roadblock of their own, which T cannot name in a notice
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select report_roadblock(:'r_t2', :'j', 'Locked room', :'b');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into notifications (to_leads, kind, roadblock_id) values (true, 'roadblock_raised', %L)$$, :'r_t2'), '42501', null, 'nor about someone else''s roadblock');

-- as S: resolve T's roadblock
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
update roadblocks set status = 'resolved', resolution_note = 'Breaker reset' where id = :'r1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select kind::text from notifications$$, $$values ('roadblock_resolved')$$, 'the tech hears it was resolved');

-- as T: request m1, and a material roadblock r4 on a waiting for it
insert into material_requests (id, job_id, description, quantity) values (:'m1', :'j', 'RJ45 jacks', 12);
select report_roadblock(:'r4', :'j', 'Waiting for material: 12 ea RJ45 jacks', :'a', :'m1');
-- as O: ordered, then delivered (which clears r4)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update material_requests set status = 'ordered' where id = :'m1';
update material_requests set status = 'delivered' where id = :'m1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select detail from notifications where kind = 'request_status' order by created_at$$,
  $$values ('ordered'), ('delivered')$$, 'the tech hears each status');
select is((select count(*)::int from notifications where kind = 'roadblock_resolved' and roadblock_id = :'r4'::uuid), 0,
  'delivered material sends one notice, not two');

-- reads, as T
select is(mark_notifications_read(null), 3, 'marks every unread notice');
select is(unread_notification_count(), 0, 'marked read');
select is(mark_notifications_read(null), 0, 'marking twice is fine');
reset role;
select id as n_leads from notifications where to_leads limit 1 \gset
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into notification_reads (notification_id) values (%L)$$, :'n_leads'), '42501', null, 'a tech cannot mark a notice they cannot read');
select is((select count(*)::int from notification_reads), 3, 'a person reads only their own marks');
-- as S: T's marks do not count for S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select cmp_ok(unread_notification_count(), '>', 0, 'marks are per person');
select throws_ok($$update notifications set detail = 'x'$$, '42501', null, 'nobody edits a notice');

reset role;
select * from finish();
rollback;
