-- 20261209150000_action_done_reads_notice.sql: ticking an action item done marks its bell notice read for whoever was
-- told, whoever ticks it. Unticking leaves the notice read. Also: a change order can be approved as 'Signed online'.
-- O = office, S = supervisor, T = tech one (tech.one@…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 'tech.one@acme-lv.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'), (:'t', 'Ana Tech', 'tech');
create function pg_temp.unread(item text) returns int language sql security definer as $$
  select count(*)::int from public.notifications n where n.action_item_id = item
    and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = n.recipient_id)$$;
create function pg_temp.item(id text) returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'title', 'Do ' || id, 'owners', jsonb_build_array(jsonb_build_object('name', 'Ana Tech', 'email', 'tech.one@acme-lv.test', 'org', 'ALV')),
    'due', null, 'dueText', 'Open', 'site', 'Greenfield', 'client', 'Clover Foods', 'priority', null, 'status', 'open')$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select import_meeting_report(jsonb_build_object('schema', 'alv-lve-actions/v1',
  'source', jsonb_build_object('report', 'DAILY OPERATIONS REPORT', 'reportType', 'daily-ops', 'reportDate', '2026-12-10', 'file', 'R.pdf'),
  'generatedAt', '2026-12-10T17:24:22.433Z', 'items', jsonb_build_array(pg_temp.item('R-A01'), pg_temp.item('R-A02'))));
select is(pg_temp.unread('R-A01') + pg_temp.unread('R-A02'), 2, 'tech one has two unread notices');

-- the supervisor ticks A01 for tech one: tech one's notice is read
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select set_action_item_done('R-A01', true);
select is(pg_temp.unread('R-A01'), 0, 'ticked done by someone else, the owner''s notice is read');
select is(pg_temp.unread('R-A02'), 1, 'the other item''s notice is still unread');

-- tech one already read A02, then ticks it: no clash
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into notification_reads (notification_id) select id from notifications where action_item_id = 'R-A02';
select lives_ok($$select set_action_item_done('R-A02', true)$$, 'ticking an item whose notice is already read works');
select set_action_item_done('R-A01', false);
select is(pg_temp.unread('R-A01'), 0, 'unticking leaves the notice read');

reset role;
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'estimates_co_approval_method_check')) like '%online%',
  'a change order can be approved as signed online');

select * from finish();
rollback;
