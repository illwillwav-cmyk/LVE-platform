-- 20261209090100_meeting_reports.sql: a meeting report's action items come in from its .actions.json. Office and
-- supervisors upload and see everything; a tech sees only the items they own. Re-importing never undoes a tick.
-- O = office, S = supervisor, T = tech one (tech.one@…), U = tech two (tech.two@…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'),
  (:'t', 'tech.one@acme-lv.test'), (:'u', 'tech.two@acme-lv.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'),
  (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech');
create function pg_temp.notices() returns setof notifications language sql security definer as 'select * from public.notifications';
create function pg_temp.owner(name text, email text, org text) returns jsonb language sql as
  $$select jsonb_build_object('name', name, 'email', email, 'org', org)$$;
-- Report R: A01 for tech one (email typed in mixed case), A02 the team's, A03 Clover's.
create function pg_temp.report(a01_title text, schema text default 'alv-lve-actions/v1') returns jsonb language sql as $$
  select jsonb_build_object('schema', schema,
    'source', jsonb_build_object('report', 'DAILY OPERATIONS REPORT', 'reportType', 'daily-ops', 'reportDate', '2026-12-10', 'file', 'R.pdf'),
    'generatedAt', '2026-12-10T17:24:22.433Z',
    'items', jsonb_build_array(
      jsonb_build_object('id', 'R-A01', 'title', a01_title, 'owner', pg_temp.owner('Ana Tech', 'Tech.One@Acme-LV.test', 'ALV'),
        'owners', jsonb_build_array(pg_temp.owner('Ana Tech', 'Tech.One@Acme-LV.test', 'ALV')), 'due', '2026-12-11', 'dueText', 'Fri',
        'site', 'Greenfield', 'client', 'Clover Farms', 'priority', 'high', 'status', 'open'),
      jsonb_build_object('id', 'R-A02', 'title', 'Send Jo the change order', 'owners', jsonb_build_array(pg_temp.owner('ALV Operations', 'ops@acme-lv.test', 'ALV')),
        'due', null, 'dueText', 'This week', 'site', 'Lot 3', 'client', 'Clover Farms', 'priority', null, 'status', 'open'),
      jsonb_build_object('id', 'R-A03', 'title', 'Get a Greenfield response', 'owners', jsonb_build_array(pg_temp.owner('Jo', null, 'Clover Farms')),
        'due', null, 'dueText', 'Open', 'site', 'Greenfield', 'client', 'Clover Farms', 'priority', 'high', 'status', 'open')))
$$;

select is((select relrowsecurity from pg_class where oid = 'public.meeting_action_items'::regclass), true, 'RLS on items');
select ok(not has_function_privilege('anon', 'public.import_meeting_report(jsonb)', 'execute'), 'anon cannot import');

-- ---- the office imports R
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select (r - 'report_id') from import_meeting_report(pg_temp.report('Send Eli the template')) r),
  '{"new": 3, "updated": 0, "matched": 1, "missing": []}'::jsonb, 'three new items, tech one matched, nobody missing');
select is((select user_id from meeting_action_owners where item_id = 'R-A01'), :'t'::uuid, 'the email matches whatever its case');
select is((select user_id from meeting_action_owners where item_id = 'R-A02'), null, 'the team item has no one person');
select results_eq($$select recipient_id, kind::text, action_item_id from pg_temp.notices()$$,
  format($$values (%L::uuid, 'action_item', 'R-A01')$$, :'t'), 'only tech one is told');
select is((select report_type || ' ' || report_date || ' ' || file_base from meeting_reports), 'daily-ops 2026-12-10 R', 'the report row');

-- ---- bad files change nothing
select throws_ok($$select import_meeting_report(pg_temp.report('x', 'alv-lve-actions/v2'))$$, null, null, 'another schema is refused');
select throws_ok($$select import_meeting_report(jsonb_set(pg_temp.report('x'), '{items,1,id}', '""'))$$, null, null, 'an item without an id is refused');
select throws_ok($$select import_meeting_report(jsonb_set(pg_temp.report('x'), '{items,2,title}', '" "'))$$, null, null, 'an item without a title is refused');
select is((select title from meeting_action_items where id = 'R-A01'), 'Send Eli the template', 'and nothing half-imported');
-- another report reusing R's item ids would overwrite R's items and leave them on R
select throws_ok($$select import_meeting_report(jsonb_set(pg_temp.report('Hijack'), '{source,file}', '"R2.pdf"'))$$, '22023',
  'item R-A01 already belongs to another report (R)', 'an item id from another report is refused');
select is((select count(*)::int from meeting_reports), 1, 'and no second report is made');

-- ---- tech one ticks A01; a corrected R keeps the tick and tells nobody again
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select id from meeting_action_items$$, $$values ('R-A01')$$, 'tech one sees only their item');
select results_eq($$select item_id from meeting_action_owners$$, $$values ('R-A01')$$, 'and only its owners');
select is((select count(*)::int from meeting_reports), 0, 'but not the report');
select lives_ok($$select set_action_item_done('R-A01', true)$$, 'tech one ticks it');
select throws_ok($$select set_action_item_done('R-A02', true)$$, '42501', null, 'a tech cannot tick the team item');
select throws_ok($$select import_meeting_report(pg_temp.report('x'))$$, '42501', null, 'a tech cannot import');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select (r - 'report_id') from import_meeting_report(pg_temp.report('Send Eli the site template')) r),
  '{"new": 0, "updated": 3, "matched": 1, "missing": []}'::jsonb, 'the corrected report updates three');
select is((select title || ' / ' || status from meeting_action_items where id = 'R-A01'), 'Send Eli the site template / done', 'new words, still done');
select is((select count(*)::int from pg_temp.notices()), 1, 'nobody told twice');

-- ---- tech two sees nothing of it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from meeting_action_items), 0, 'tech two sees no item');
select throws_ok($$select set_action_item_done('R-A01', false)$$, '42501', null, 'nor ticks one');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('meeting-reports', 'x.pdf')$$, null, null, 'nor writes a PDF');

-- ---- the supervisor sees all and ticks the team item
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from meeting_action_items), 3, 'the supervisor sees every item');
select lives_ok($$select set_action_item_done('R-A02', true)$$, 'and ticks the team item');
select is((select done_by from meeting_action_items where id = 'R-A02'), :'s'::uuid, 'who ticked it is kept');

-- ---- someone named before they had a login: linked when they open Home, with no bell
reset role;
insert into meeting_action_owners (item_id, position, name, email, org) values ('R-A03', 1, 'Devon Tech', 'TECH.two@acme-lv.test', 'ALV');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is(link_my_action_items(), 1, 'tech two links their waiting item');
select is(link_my_action_items(), 0, 'once');
select results_eq($$select id from meeting_action_items$$, $$values ('R-A03')$$, 'and now sees it');
select is((select count(*)::int from pg_temp.notices() where recipient_id = :'u'), 0, 'with no bell');

select * from finish();
rollback;
