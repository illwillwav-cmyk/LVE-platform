begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- 20261209160000_follow_up_snooze.sql. O = office, T = tech.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'), ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'), ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into estimates (id, title, estimator_id, status, customer_id, estimate_number) values
  ('00000000-0000-0000-0000-0000000000e1', 'Lobby', '00000000-0000-0000-0000-00000000000a', 'sent', '00000000-0000-0000-0000-0000000000c1', 99601);

select ok((select relrowsecurity from pg_class where oid = 'public.estimate_follow_ups'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.estimate_follow_ups', 'select'), 'anon has no grant');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select lives_ok($$insert into estimate_follow_ups (estimate_id, follow_up_on, note)
  values ('00000000-0000-0000-0000-0000000000e1', '2026-12-22', 'Called, check Friday')
  on conflict (estimate_id) do update set follow_up_on = excluded.follow_up_on, note = excluded.note$$,
  'the office snoozes a follow-up with a note');
select is((select follow_up_on::text || ' ' || note || ' ' || (updated_by = '00000000-0000-0000-0000-00000000000a')::text
  from estimate_follow_ups), '2026-12-22 Called, check Friday true', 'the day, the note and who are kept');
select lives_ok($$update estimate_follow_ups set lost_reason = 'Went with the low bid'
  where estimate_id = '00000000-0000-0000-0000-0000000000e1'$$, 'the office keeps a Lost reason');
select throws_ok($$update estimate_follow_ups set note = repeat('x', 201)$$, '23514', null, 'a note is one line, not an essay');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from estimate_follow_ups), 0, 'a tech reads none');
update estimate_follow_ups set follow_up_on = '2027-01-01';
reset role;
select is((select follow_up_on::text from estimate_follow_ups), '2026-12-22', 'nor snoozes one');

delete from estimates where id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from estimate_follow_ups), 0, 'it goes with its estimate');

select * from finish();
rollback;
