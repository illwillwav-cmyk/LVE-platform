begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

-- RFIs: office only, numbered per customer code at send, frozen after send, answered once by the link's holder
-- through the service role, and each office user told.

\set o '00000000-0000-0000-0000-00000000000a'
\set o2 '00000000-0000-0000-0000-0000000000a2'
\set t '00000000-0000-0000-0000-00000000000b'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set c2 '00000000-0000-0000-0000-0000000000c2'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'o2', 'o2@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'o2', 'O2', 'office'), (:'t', 'Tess', 'tech');
insert into customers (id, name) values (:'c1', 'Arizona Farm'), (:'c2', 'Other');
select repeat('a', 43) as tok1, repeat('b', 43) as tok2, repeat('c', 43) as tok3, repeat('d', 43) as tok4 \gset
select '{"sections": [{"id": "s1", "title": "Zoom", "questions": [
  {"id": "q1", "text": "Calls?", "detail": "", "choices": ["Desk", "Mobile"]},
  {"id": "q2", "text": "Height?", "detail": "", "choices": []}]}]}' as snap \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('E1', :'c1') as e1 \gset
insert into rfis (estimate_id, customer_id, subject) values (:'e1', :'c1', 'Intercoms') returning id as r1 \gset
insert into rfis (estimate_id, customer_id) values (:'e1', :'c1') returning id as r2 \gset
insert into rfis (estimate_id, customer_id) values (:'e1', :'c1') returning id as r3 \gset
insert into rfis (estimate_id, customer_id) values (:'e1', :'c1') returning id as r4 \gset
select is((select status::text from rfis where id = :'r1'), 'draft', 'office writes a draft on an estimate');
select throws_ok(format($$insert into rfis (estimate_id, job_id, customer_id) values (%L, gen_random_uuid(), %L)$$, :'e1', :'c1'),
  '23514', null, 'not both an estimate and a job');
select throws_ok(format($$insert into rfis (customer_id) values (%L)$$, :'c1'), '23514', null, 'one of an estimate or a job');
select throws_ok(format($$insert into rfis (estimate_id, customer_id, status) values (%L, %L, 'sent')$$, :'e1', :'c1'),
  '42501', null, 'office cannot write a sent RFI directly');

-- numbering
select throws_ok(format($$select send_rfi(%L, %L, '{}')$$, :'r1', :'tok1'), 'P0001', 'customer has no RFI code', 'a customer needs a code');
select throws_ok(format($$update customers set rfi_code = 'AZ-1' where id = %L$$, :'c1'), '23514', null, 'a code is letters and digits');
update customers set rfi_code = 'AZFARM' where id = :'c1';
select throws_ok(format($$update customers set rfi_code = 'AZFARM' where id = %L$$, :'c2'), '23505', null, 'two customers cannot share a code');
select throws_ok(format($$update customers set rfi_code = 'azfarm' where id = %L$$, :'c2'), '23514', null, 'nor in lower case');
select throws_ok(format($$select send_rfi(%L, 'short', '{}')$$, :'r1'), 'P0001', 'token is too short', 'a long token');
select is(send_rfi(:'r1', :'tok1', :'snap'), 'ALV-RFI-AZFARM-001', 'the first RFI is 001');
select is(send_rfi(:'r2', :'tok2', '{"subject": "Two"}'), 'ALV-RFI-AZFARM-002', 'the second is 002');
select ok((select snapshot ->> 'number' = 'ALV-RFI-AZFARM-001'
                  and snapshot ->> 'issued' = to_char(now() at time zone 'America/Phoenix', 'YYYY-MM-DD')
                  and snapshot -> 'sections' -> 0 ->> 'id' = 's1'
                  and status = 'sent' and seq = 1 and token = :'tok1' and sent_at is not null
           from rfis where id = :'r1'), 'send freezes the snapshot with its number and issued date');

-- frozen after send
update rfis set subject = 'Changed' where id = :'r1';
select is((select subject from rfis where id = :'r1'), 'Intercoms', 'a sent RFI cannot be edited');
delete from rfis where id = :'r1';
select is((select count(*)::int from rfis where id = :'r1'), 1, 'nor deleted');
select throws_ok(format($$update rfis set status = 'sent' where id = %L$$, :'r3'), '42501', null, 'nor a draft marked sent by hand');
select throws_ok(format($$select send_rfi(%L, %L, '{}')$$, :'r1', :'tok3'), 'P0001', 'rfi is not a draft', 'nor sent twice');
select throws_ok(format($$select send_rfi(%L, %L, 'null')$$, :'r3', :'tok3'), 'P0001', 'snapshot is required', 'a snapshot is an object');
update rfis set subject = 'Draft edit' where id = :'r4';
select is((select subject from rfis where id = :'r4'), 'Draft edit', 'a draft can be edited');

-- codes: changing one's own is fine; a code issued on an RFI is never taken by another customer
select lives_ok(format($$update customers set rfi_code = 'AZF2' where id = %L$$, :'c1'), 'a customer changes its code');
select throws_ok(format($$update customers set rfi_code = 'AZFARM' where id = %L$$, :'c2'), '23505', 'code already used on an RFI',
  'an issued code stays with its customer');
select lives_ok(format($$update customers set rfi_code = 'AZ' where id = %L$$, :'c2'), 'a prefix of an issued code is free');
-- a number made by hand in the way of the next one
reset role;
update rfis set number = 'ALV-RFI-AZF2-003' where id = :'r4';
set local role authenticated;
select throws_ok(format($$select send_rfi(%L, %L, '{}')$$, :'r3', :'tok3'), 'P0001', 'RFI number already used', 'a number is never reused');

-- techs see and write nothing
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from rfis), 0, 'a tech reads no RFIs');
select throws_ok(format($$insert into rfis (estimate_id, customer_id) values (%L, %L)$$, :'e1', :'c1'), '42501', null, 'a tech writes none');
select throws_ok(format($$select send_rfi(%L, %L, '{}')$$, :'r3', :'tok3'), '42501', 'office only', 'nor sends one');

-- the public link
reset role;
update rfis set token = :'tok3' where id = :'r3';   -- a token on a draft is never served
set local role anon;
select throws_ok('select * from rfis', '42501', null, 'anon cannot read the table');
select is(get_rfi_by_token(:'tok1') -> 'snapshot' ->> 'number', 'ALV-RFI-AZFARM-001', 'the link reads a sent RFI');
select is(get_rfi_by_token(:'tok1') ->> 'status', 'sent', 'with its status');
select ok(not (get_rfi_by_token(:'tok1') ? 'token') and not (get_rfi_by_token(:'tok1') ? 'answered_email'), 'and nothing else');
select is(get_rfi_by_token(:'tok3'), null, 'not a draft');
select is(get_rfi_by_token('nope'), null, 'nor a random string');
select mark_rfi_viewed(:'tok1');
select mark_rfi_viewed(:'tok1');
select mark_rfi_viewed(:'tok3');
reset role;
select ok((select view_count = 2 and first_viewed_at is not null from rfis where id = :'r1'), 'views are counted');
select is((select view_count from rfis where id = :'r3'), 0, 'but not on a draft');

-- answering: the service role only
set local role anon;
select throws_ok(format($$select answer_rfi(%L, '{}', 'Ann', 'a@b.co', '', '')$$, :'tok1'), '42501', null, 'anon cannot answer directly');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select answer_rfi(%L, '{}', 'Ann', 'a@b.co', '', '')$$, :'tok1'), '42501', null, 'nor the office');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok(format($$select answer_rfi(%L, '[]', 'Ann', 'a@b.co', '', '')$$, :'tok1'), 'P0001', 'answers are not valid', 'answers are an object');
select throws_ok(format($$select answer_rfi(%L, '{"qx": {"choices": [], "text": ""}}', 'Ann', 'a@b.co', '', '')$$, :'tok1'),
  'P0001', 'not a question of this RFI', 'only this RFI''s questions');
select throws_ok(format($$select answer_rfi(%L, '{"q1": {"choices": 0, "text": ""}}', 'Ann', 'a@b.co', '', '')$$, :'tok1'),
  'P0001', 'answer is not valid', 'an answer is choices and text');
select throws_ok(format($$select answer_rfi(%L, '{"q1": {"choices": [2], "text": ""}}', 'Ann', 'a@b.co', '', '')$$, :'tok1'),
  'P0001', 'choice is out of range', 'a choice is one of the question''s');
select throws_ok(format($$select answer_rfi(%L, jsonb_build_object('q2', jsonb_build_object('choices', '[]'::jsonb, 'text', repeat('x', 4001))),
  'Ann', 'a@b.co', '', '')$$, :'tok1'), 'P0001', 'response is too long', 'at most 4,000 characters');
select throws_ok(format($$select answer_rfi(%L, '{}', ' ', 'a@b.co', '', '')$$, :'tok1'), 'P0001', 'name is required', 'a name');
select throws_ok(format($$select answer_rfi(%L, '{}', 'Ann', 'ann@example', '', '')$$, :'tok1'), 'P0001', 'email is not valid', 'an email');
select throws_ok(format($$select answer_rfi(%L, '{}', 'Ann', 'a@b.co', '', '')$$, :'tok3'), 'P0001', 'rfi is not open', 'not a draft');
select is(answer_rfi(:'tok1', '{"q1": {"choices": [0, 1], "text": "Both"}, "q2": {"choices": [], "text": "48 in"}}',
  'Ann Lee', 'ann@example.com', '10.0.0.1', 'Phone'), :'r1'::uuid, 'a valid answer is stored');
select throws_ok(format($$select answer_rfi(%L, '{}', 'Ann', 'a@b.co', '', '')$$, :'tok1'), 'P0001', 'rfi is not open', 'only once');

reset role;
select ok((select status = 'answered' and answers -> 'q1' -> 'choices' = '[0, 1]' and answered_name = 'Ann Lee'
                  and answered_email = 'ann@example.com' and answered_ip = '10.0.0.1' and answered_at is not null
           from rfis where id = :'r1'), 'the RFI is answered');
select results_eq(
  format($$select recipient_id, actor_id from notifications where kind = 'rfi_answered' and rfi_id = %L order by recipient_id$$, :'r1'),
  format($$values (%L::uuid, null::uuid), (%L::uuid, null::uuid)$$, :'o', :'o2'),
  'each office user is told, by no one');
set local role anon;
select is(get_rfi_by_token(:'tok1') ->> 'answered_name', 'Ann Lee', 'the link shows the answer');
reset role;

select throws_ok(format($$delete from estimates where id = %L$$, :'e1'), '23503', null, 'an estimate with RFIs is not deleted');

select * from finish();
rollback;
