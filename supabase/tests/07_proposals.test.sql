begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

-- fixtures, as postgres. Generated ids are captured with \gset; inside $$ strings they go in through format(%L).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select repeat('a', 43) as tok, repeat('b', 43) as tok2, repeat('c', 43) as tok3, repeat('d', 43) as tok4 \gset

-- as O: an estimate with one line and a draft proposal; E2 will be accepted by hand
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1 from estimates where title = 'P1' \gset
select id as e2, current_version_id as v2 from estimates where title = 'P2' \gset
insert into estimate_lines (version_id, section_id, sort_order, description, quantity, unit_cost_cents)
  select :'v1', id, 1, 'Dome camera', 1, 18950 from estimate_sections where version_id = :'v1';
insert into proposals (version_id, price_display, scope) values (:'v1', 'by_section', 'Scope text'), (:'v2', 'lump_sum', '');
-- the show/hide switches: an object, empty until a switch is moved
select is((select options from proposals where version_id = :'v2'), '{}'::jsonb, 'no switches saved by default');
select throws_ok(format($$update proposals set options = '[]' where version_id = %L$$, :'v1'), '23514');
update proposals set options = '{"signature": true}' where version_id = :'v1';
reset role;
update estimates set accepted_alternate_ids = '{00000000-0000-0000-0000-0000000000ff}' where id = :'e1';

-- as O: publishing
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select publish_proposal(%L, 'short', '{}')$$, :'v1'), 'P0001', 'token is too short');
select throws_ok(format($$select publish_proposal(gen_random_uuid(), %L, '{}')$$, :'tok'), 'P0001', 'not the current version of an estimate');
select lives_ok(format($$select publish_proposal(%L, %L, '{"totalCents": 623137}')$$, :'v1', :'tok'));
select results_eq(format($$select e.status::text, v.locked_at is not null, p.sent_at is not null, e.accepted_alternate_ids = '{}', e.accepted_at is null
                    from estimates e join estimate_versions v on v.id = e.current_version_id join proposals p on p.version_id = v.id
                    where e.id = %L$$, :'e1'), $$values ('sent', true, true, true, true)$$, 'publish locks the version and sets Sent');
select is((select snapshot ->> 'totalCents' from proposals where version_id = :'v1'), '623137', 'snapshot stored');
select throws_ok(format($$select publish_proposal(%L, %L, '{}')$$, :'v1', :'tok2'), 'P0001', 'cannot publish a locked version');
update proposals set snapshot = '{"totalCents": 1}' where version_id = :'v1';
select is((select snapshot ->> 'totalCents' from proposals where version_id = :'v1'), '623137', 'a sent snapshot cannot be edited');
-- a version locked by a hand acceptance cannot be sent; a token written straight onto it beforehand is never served
update proposals set token = :'tok3', snapshot = '{"totalCents": 9}' where version_id = :'v2';
select accept_estimate(:'e2', '{}', 0);
select throws_ok(format($$select publish_proposal(%L, %L, '{}')$$, :'v2', :'tok2'), 'P0001', 'cannot publish a locked version');
select is((select status::text from estimates where id = :'e2'), 'accepted', 'the accepted estimate is untouched');
select is((select count(*)::int from proposals), 2, 'office reads proposals');

-- as anon: no direct reads, only the two functions
set local role anon;
select throws_ok('select * from proposals', '42501');
select throws_ok('select * from estimates', '42501');
select throws_ok('select * from estimate_versions', '42501');
select throws_ok('select * from estimate_sections', '42501');
select throws_ok('select * from estimate_lines', '42501');
select throws_ok('select * from estimate_line_components', '42501');
select throws_ok('select * from estimate_labour_rates', '42501');
select throws_ok(format($$select publish_proposal(%L, %L, '{}')$$, :'v1', :'tok2'), '42501');
select is(get_proposal_by_token('nope-nope-nope-nope-nope-nope-nope-nope-nope'), null, 'unknown token');
select is(get_proposal_by_token(''), null, 'malformed token');
select is(get_proposal_by_token(null), null, 'no token');
select is(get_proposal_by_token(:'tok') -> 'snapshot' ->> 'totalCents', '623137');
select is((get_proposal_by_token(:'tok') ->> 'superseded')::boolean, false);
select is(get_proposal_by_token(:'tok3'), null, 'a token written directly, never published, is not served even once its version is locked');
select is((select array_agg(k order by k) from jsonb_object_keys(get_proposal_by_token(:'tok')) k),
          array['snapshot', 'superseded'], 'returns the stored snapshot and nothing else');
-- Review Focus 1, database half: reading the proposal is not a view
reset role;
select is((select status::text from estimates where id = :'e1'), 'sent', 'fetching the proposal does not mark it viewed');
set local role anon;
select lives_ok(format($$select mark_proposal_viewed(%L)$$, :'tok'));
select lives_ok($$select mark_proposal_viewed('nope-nope-nope-nope-nope-nope-nope-nope-nope')$$, 'unknown token is ignored');
reset role;
select is((select status::text from estimates where id = :'e1'), 'viewed');
select results_eq(format($$select view_count, first_viewed_at is not null from proposals where token = %L$$, :'tok'), $$values (1, true)$$);
select is((select sum(view_count)::int from proposals), 1, 'the unknown token counted nothing');
set local role anon;
select mark_proposal_viewed(:'tok');
reset role;
select is((select view_count from proposals where token = :'tok'), 2);
-- a decided estimate is never moved by a view
update estimates set status = 'accepted', accepted_at = now() where id = :'e1';
set local role anon;
select mark_proposal_viewed(:'tok');
reset role;
select is((select status::text from estimates where id = :'e1'), 'accepted');

-- after a revision the old link is superseded and views do not touch the new draft
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select revise_estimate(:'e1');
set local role anon;
select mark_proposal_viewed(:'tok');
select is((get_proposal_by_token(:'tok') ->> 'superseded')::boolean, true);
reset role;
select is((select status::text from estimates where id = :'e1'), 'draft');
select results_eq(format($$select p.scope, p.price_display::text, p.token is null, p.snapshot is null, p.sent_at is null, p.options ->> 'signature'
                    from proposals p join estimates e on e.current_version_id = p.version_id where e.id = %L$$, :'e1'),
                  $$values ('Scope text', 'by_section', true, true, true, 'true')$$, 'proposal wording and switches carried to the new version, unsent');
-- an office user writing a link straight onto the unlocked new version: nothing is served or counted
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update proposals set token = :'tok4', snapshot = '{"totalCents": 9}', sent_at = now()
  where version_id = (select current_version_id from estimates where id = :'e1');
select is((select count(*)::int from proposals where token = :'tok4'), 1, 'the direct write landed');
set local role anon;
select is(get_proposal_by_token(:'tok4'), null, 'a link on an unlocked version is not served');
select mark_proposal_viewed(:'tok4');
select mark_proposal_viewed(:'tok3');
reset role;
select results_eq($$select view_count, first_viewed_at is null from proposals where snapshot ->> 'totalCents' = '9'$$,
                  $$values (0, true), (0, true)$$, 'views of unpublished links change nothing');
select is((select status::text from estimates where id = :'e1'), 'draft', 'a view of an unpublished link moves no status');

-- as T: no proposals, cannot send
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from proposals');
select throws_ok(format($$select publish_proposal(%L, %L, '{}')$$, :'v1', :'tok2'), '42501');
select throws_ok(format($$insert into proposals (version_id) values (%L)$$, :'v1'), '42501');
update proposals set scope = 'tech edit';
reset role;
select is((select count(*)::int from proposals where scope = 'tech edit'), 0, 'tech cannot edit proposals');

-- function rights, as postgres
select ok(not has_function_privilege('anon', 'publish_proposal(uuid, text, jsonb)', 'execute'), 'anon cannot publish');
select ok(has_function_privilege('anon', 'get_proposal_by_token(text)', 'execute'), 'anon can read by token');
select ok(has_function_privilege('anon', 'mark_proposal_viewed(text)', 'execute'), 'anon can record a view');
select is_empty($$select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
                  and proconfig is distinct from array['search_path=""']$$, 'every definer function pins an empty search_path');

select * from finish();
rollback;
