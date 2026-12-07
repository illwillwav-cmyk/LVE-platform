begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- fixtures, as postgres: O = office, T = tech. Generated ids are captured with \gset.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select repeat('a', 43) as tok, repeat('b', 43) as tok2, repeat('c', 43) as tok3, repeat('d', 43) as tok4, repeat('e', 43) as tok5 \gset

-- as O: project P with phases p1, p2 (draft, one line each) and p3 (declined); a proposals row on P's version
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_project('Campus', '00000000-0000-0000-0000-0000000000c1');
select id as "P", current_version_id as "vP" from estimates where title = 'Campus' \gset
select add_phase(:'P', 'Building A');
select add_phase(:'P', 'Building B');
select add_phase(:'P', 'Building C');
select id as p1, current_version_id as v1 from estimates where title = 'Building A' \gset
select id as p2, current_version_id as v2 from estimates where title = 'Building B' \gset
select id as p3 from estimates where title = 'Building C' \gset
insert into estimate_lines (version_id, section_id, sort_order, description, quantity, unit_cost_cents)
  select version_id, id, 1, 'Dome camera', 1, 18950 from estimate_sections where version_id in (:'v1', :'v2');
update estimates set status = 'declined' where id = :'p3';
insert into proposals (version_id, price_display, scope) values (:'vP', 'by_section', 'Whole campus');

select throws_ok(format($$select publish_project_proposal(%L, array[%L]::uuid[], %L, '{}')$$, :'P', :'p1', :'tok'),
                 'P0001', 'phases do not match the project''s open phases');
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], 'short', '{}')$$, :'P', :'p1', :'p2'),
                 'P0001', 'token is too short');
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], %L, '{}')$$, :'p1', :'p1', :'p2', :'tok'),
                 'P0001', 'project not found');
select lives_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], %L, '{"title":"Campus"}')$$, :'P', :'p1', :'p2', :'tok'));
select results_eq(format($$select status::text from estimates where id in (%L, %L, %L, %L) order by is_project desc, phase_no$$, :'P', :'p1', :'p2', :'p3'),
                  $$values ('sent'), ('sent'), ('sent'), ('declined')$$, 'sending marks the project and its open phases Sent');
select is((select count(*)::int from estimate_versions v join estimates e on e.current_version_id = v.id
           where e.id in (:'P', :'p1', :'p2') and v.locked_at is not null), 3, 'sending locks the project and every phase in it');
select is((get_proposal_by_token(:'tok'))->>'superseded', 'false');
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'tok2'),
                 'P0001', 'cannot publish a locked version');

-- the customer opens it
select lives_ok(format($$select mark_proposal_viewed(%L)$$, :'tok'));
select is((select status::text from estimates where id = :'P'), 'viewed');
select results_eq(format($$select status::text from estimates where id in (%L, %L, %L) order by phase_no$$, :'p1', :'p2', :'p3'),
                  $$values ('viewed'), ('viewed'), ('declined')$$, 'opening a project link moves the phases in it to Viewed');

-- Review Focus 6: revising a phase withdraws the project link
select lives_ok(format($$select revise_estimate(%L)$$, :'p2'));
select results_eq(format($$select status::text from estimates where id in (%L, %L) order by is_project desc$$, :'P', :'p2'),
                  $$values ('draft'), ('draft')$$, 'the project and the phase are both back to Draft');
select is((get_proposal_by_token(:'tok'))->>'superseded', 'true', 'revising a phase supersedes the project link');
select is((select status::text from estimates where id = :'p1'), 'viewed', 'the other phase is not touched');
select is((select count(*)::int from proposals pr join estimates e on e.current_version_id = pr.version_id where e.id = :'P'), 1,
          'the project''s new version carries the wording forward');

-- a phase whose project has no link out revises alone
select lives_ok(format($$select revise_estimate(%L)$$, :'p1'));
select is((select count(*)::int from estimate_versions where estimate_id = :'P'), 2, 'the project was not revised a second time');

-- a second link from the new versions
select lives_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'tok2'));

-- a sent project is never a dead end: add a phase, revise the project alone, send again
select lives_ok(format($$select add_phase(%L, 'Building D')$$, :'P'));
select id as p4 from estimates where title = 'Building D' \gset
select is((get_proposal_by_token(:'tok2'))->>'superseded', 'false', 'adding a phase does not withdraw the live link');
select lives_ok(format($$select revise_estimate(%L)$$, :'P'), 'the project can be revised on its own');
select is((get_proposal_by_token(:'tok2'))->>'superseded', 'true');
select results_eq(format($$select status::text, (select count(*)::int from estimate_versions v where v.estimate_id = e.id)
                           from estimates e where id in (%L, %L, %L) order by phase_no$$, :'p1', :'p2', :'p4'),
                  $$values ('sent', 2), ('sent', 2), ('draft', 1)$$, 'revising the project touches no phase');
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'tok3'),
                 'P0001', 'phases do not match the project''s open phases');
select lives_ok(format($$select publish_project_proposal(%L, array[%L, %L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'p4', :'tok3'),
                'the new link takes the added phase beside the phases already locked');
select is((select count(*)::int from estimate_versions v join estimates e on e.current_version_id = v.id
           where e.id = :'p4' and v.locked_at is not null), 1);

-- Review item 4: a phase sent on its own after the project link went out is not in that link; revising it leaves the link alone
select lives_ok(format($$select add_phase(%L, 'Building E')$$, :'P'));
select id as p5, current_version_id as v5 from estimates where title = 'Building E' \gset
insert into proposals (version_id, scope) values (:'v5', 'Annex');
select lives_ok(format($$select publish_proposal(%L, %L, '{}')$$, :'v5', :'tok4'));
select lives_ok(format($$select revise_estimate(%L)$$, :'p5'));
select is((get_proposal_by_token(:'tok3'))->>'superseded', 'false', 'revising a phase not in the project link leaves the link out');
select is((select status::text from estimates where id = :'P'), 'sent', 'and the project Sent');

-- as T, then anon
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'p4', :'tok5'), '42501');
reset role;
set local role anon;
select throws_ok(format($$select publish_project_proposal(%L, array[%L, %L, %L]::uuid[], %L, '{}')$$, :'P', :'p1', :'p2', :'p4', :'tok5'), '42501');
reset role;
select results_eq($$select p.proname::text collate "default" from pg_proc p where p.pronamespace = 'public'::regnamespace
                  and has_function_privilege('anon', p.oid, 'execute') order by 1$$,
                  $$values ('get_proposal_by_token'), ('get_rfi_by_token'), ('mark_proposal_viewed'), ('mark_rfi_viewed')$$,
                  'anon still executes only the proposal-link and RFI-link functions');

select * from finish();
rollback;
