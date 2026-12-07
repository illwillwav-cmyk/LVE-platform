begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- RFI upgrade: answers checked against each question's kind (no kind = many, as sent before), and office-only
-- RFI templates.

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set c1 '00000000-0000-0000-0000-0000000000c1'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'Tess', 'tech');
insert into customers (id, name, rfi_code) values (:'c1', 'Arizona Farm', 'AZFARM');
select repeat('a', 43) as tok1, repeat('b', 43) as tok2 \gset
-- tok1: a snapshot sent before this release (no kind); tok2: one question of each kind
select '{"sections": [{"id": "s1", "title": "Old", "questions": [
  {"id": "q1", "text": "Calls?", "detail": "", "choices": ["Desk", "Mobile"]}]}]}' as snap1 \gset
select '{"sections": [{"id": "s1", "title": "New", "questions": [
  {"id": "one", "kind": "one", "text": "Pick", "detail": "", "choices": ["Yes", "No"]},
  {"id": "many", "kind": "many", "text": "Ticks", "detail": "", "choices": ["A", "B"]},
  {"id": "date", "kind": "date", "text": "When?", "detail": "", "choices": []},
  {"id": "num", "kind": "number", "unit": "in.", "text": "Height?", "detail": "", "choices": []},
  {"id": "txt", "kind": "text", "text": "Notes?", "detail": "", "choices": []}]}]}' as snap2 \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('E1', :'c1') as e1 \gset
insert into rfis (estimate_id, customer_id) values (:'e1', :'c1') returning id as r1 \gset
insert into rfis (estimate_id, customer_id) values (:'e1', :'c1') returning id as r2 \gset
select send_rfi(:'r1', :'tok1', :'snap1');
select send_rfi(:'r2', :'tok2', :'snap2');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
-- each refusal runs on the open tok2 RFI; a valid answer then closes it
create function pg_temp.ans(p_answers text) returns text language sql as
  $$ select format('select answer_rfi(%L, %L, ''Ann'', ''a@b.co'', '''', '''')', repeat('b', 43), p_answers) $$;

select throws_ok(pg_temp.ans('{"one": {"choices": [0, 1], "text": ""}}'), 'P0001', 'answer does not fit the question', 'one: at most one tick');
select throws_ok(pg_temp.ans('{"one": {"choices": [0], "text": "", "value": "x"}}'), 'P0001', 'answer does not fit the question', 'one: no value');
select throws_ok(pg_temp.ans('{"many": {"choices": [0], "text": "", "value": "x"}}'), 'P0001', 'answer does not fit the question', 'many: no value');
select throws_ok(pg_temp.ans('{"date": {"choices": [0], "text": ""}}'), 'P0001', 'answer does not fit the question', 'date: no choices');
select throws_ok(pg_temp.ans('{"date": {"choices": [], "text": "", "value": "2026-02-30"}}'), 'P0001', 'date is not valid', 'date: a real date');
select throws_ok(pg_temp.ans('{"date": {"choices": [], "text": "", "value": "12/12/2026"}}'), 'P0001', 'date is not valid', 'date: YYYY-MM-DD');
select throws_ok(pg_temp.ans('{"date": {"choices": [], "text": "", "value": "20261-12-12"}}'), 'P0001', 'date is not valid', 'date: four-digit year');
select throws_ok(pg_temp.ans('{"num": {"choices": [0], "text": ""}}'), 'P0001', 'answer does not fit the question', 'number: no choices');
select throws_ok(pg_temp.ans('{"num": {"choices": [], "text": "", "value": "1e3"}}'), 'P0001', 'number is not valid', 'number: no exponent');
select throws_ok(pg_temp.ans('{"num": {"choices": [], "text": "", "value": "abc"}}'), 'P0001', 'number is not valid', 'number: digits');
select throws_ok(pg_temp.ans('{"num": {"choices": [], "text": "", "value": "1234567890.12"}}'), 'P0001', 'number is not valid', 'number: at most 12 characters');
select throws_ok(pg_temp.ans('{"txt": {"choices": [0], "text": ""}}'), 'P0001', 'answer does not fit the question', 'text: no choices');
select throws_ok(pg_temp.ans('{"txt": {"choices": [], "text": "", "value": "x"}}'), 'P0001', 'answer does not fit the question', 'text: no value');
select throws_ok(pg_temp.ans('{"txt": {"choices": [], "text": "", "other": ""}}'), 'P0001', 'answer is not valid', 'only choices, text and value');
select throws_ok(pg_temp.ans('{"num": {"choices": [], "text": "", "value": 48}}'), 'P0001', 'answer is not valid', 'value is a string');
select throws_ok(pg_temp.ans('{"one": {"choices": [2], "text": ""}}'), 'P0001', 'choice is out of range', 'existing checks still run');
select is(answer_rfi(:'tok2', '{"one": {"choices": [1], "text": "", "value": ""}, "many": {"choices": [0, 1], "text": ""},
  "date": {"choices": [], "text": "", "value": "2026-12-12"}, "num": {"choices": [], "text": "", "value": "-1.5"},
  "txt": {"choices": [], "text": "See notes", "value": ""}}', 'Ann', 'a@b.co', '', ''), :'r2'::uuid, 'one answer of each kind is stored');
reset role;
update rfis set status = 'sent', answers = null where id = :'r2';
set local role service_role;
select lives_ok(format($$select answer_rfi(%L, '{"one": {"choices": [], "text": ""}, "date": {"choices": [], "text": "", "value": ""},
  "num": {"choices": [], "text": "", "value": "48"}}', 'Ann', 'a@b.co', '', '')$$, :'tok2'), 'blanks and a whole number are fine');
select lives_ok(format($$select answer_rfi(%L, '{"q1": {"choices": [0, 1], "text": "Both"}}', 'Ann', 'a@b.co', '', '')$$, :'tok1'),
  'an RFI sent before kinds still takes several ticks');

-- templates: office only
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into rfi_templates (name, sections) values ('Intercom', :'snap2'::jsonb -> 'sections') returning id as tp \gset
select ok((select created_by = :'o'::uuid and background = '' and responsibility = '' and jsonb_array_length(sections) = 1
           from rfi_templates where id = :'tp'), 'office saves a template');
update rfi_templates set name = 'Intercoms', background = 'Bg' where id = :'tp';
select is((select name || '/' || background from rfi_templates where id = :'tp'), 'Intercoms/Bg', 'and renames it');
select throws_ok($$insert into rfi_templates (name) values ('INTERCOMS')$$, '23505', null, 'names are unique ignoring case');
select throws_ok($$insert into rfi_templates (name) values ('')$$, '23514', null, 'a name is required');
select throws_ok($$insert into rfi_templates (name) values ('  ')$$, '23514', null, 'not just spaces');
select throws_ok(format($$insert into rfi_templates (name) values (%L)$$, repeat('x', 81)), '23514', null, 'at most 80 characters');
select lives_ok(format($$insert into rfi_templates (name) values (%L)$$, repeat('x', 80)), '80 is fine');
select throws_ok($$insert into rfi_templates (name, sections) values ('Obj', '{}')$$, '23514', null, 'sections are an array');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from rfi_templates), 0, 'a tech sees no templates');
select throws_ok($$insert into rfi_templates (name) values ('Tech')$$, '42501', null, 'nor writes one');
update rfi_templates set name = 'Hacked';
reset role;
select is((select count(*)::int from rfi_templates where name = 'Hacked'), 0, 'nor changes one');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from rfi_templates where id = :'tp';
select is((select count(*)::int from rfi_templates where id = :'tp'), 0, 'office deletes a template');
reset role;
select ok(not has_table_privilege('anon', 'public.rfi_templates', 'select')
          and not has_table_privilege('authenticated', 'public.rfi_templates', 'truncate'), 'default grants revoked');

select * from finish();
rollback;
