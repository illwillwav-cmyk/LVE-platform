begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- fixtures, as postgres: O and O2 = office, T = tech, S = supervisor
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'o2@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-0000000000a2', 'O2', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name, company_name, email) values ('00000000-0000-0000-0000-0000000000c1', 'Quinn Zebra', 'Zebra HOA', 'quinn@zebra.test');
insert into properties (id, customer_id, street1, city) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '77 Okapi Way', 'Mesa');

-- ============ shape ============
select has_column('estimates', 'reminders_on', 'follow-ups switch on the estimate');
select col_default_is('estimates', 'reminders_on', 'true', 'follow-ups default on');
select has_column('company_settings', 'proposal_email_message', 'the default message');
select has_table('proposal_emails');
select has_table('customer_requests');
select has_column('job_walks', 'visit_starts_at', 'a walk can be booked');
select has_column('notifications', 'proposal_email_id', 'a follow-up notice links its email');

-- ============ as O: an estimate, sent; a first email logged ============
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Okapi gate', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1, estimate_number as n1 from estimates where title = 'Okapi gate' \gset
insert into proposals (version_id) values (:'v1');
select publish_proposal(:'v1', repeat('z', 43), '{"number": "E-1 v1"}');
select lives_ok($$insert into proposal_emails (estimate_id, version_id, kind, to_email)
  select id, current_version_id, 'sent', 'quinn@zebra.test' from estimates where title = 'Okapi gate'$$, 'the office logs its own send');
select is((select sent_by from proposal_emails), '00000000-0000-0000-0000-00000000000a'::uuid, 'as itself');
select throws_ok($$insert into proposal_emails (estimate_id, version_id, kind, to_email)
  select id, current_version_id, 'reminder', 'quinn@zebra.test' from estimates where title = 'Okapi gate'$$, '42501', null,
  'only the scheduled function writes reminders');
select throws_ok($$insert into proposal_emails (estimate_id, version_id, kind, to_email, sent_by)
  select id, current_version_id, 'sent', 'q@z.test', '00000000-0000-0000-0000-0000000000a2' from estimates where title = 'Okapi gate'$$, '42501', null,
  'and never in another person''s name');
select throws_ok($$update proposal_emails set to_email = 'x@y.test'$$, '42501', null, 'the log is never edited');
select throws_ok($$delete from proposal_emails$$, '42501', null, 'or deleted');
select lives_ok($$update estimates set reminders_on = false where title = 'Okapi gate'$$, 'follow-ups can be turned off on a sent estimate');
select is((select reminders_on from estimates where title = 'Okapi gate'), false, 'and stay off');
select lives_ok($$update company_settings set proposal_email_message = 'Hello there'$$, 'the office sets the default message');

-- requests: a prospect, then a known customer
select lives_ok($$insert into customer_requests (contact_name, contact_phone, what_for, site_address, notes)
  values ('Pat Okapi', '602-555-0101', 'Two gate cameras', '12 Main St', 'call first')$$, 'a prospect''s request');
select throws_ok($$insert into customer_requests (what_for) values ('nobody')$$, '23514', null, 'a request says who called');
select throws_ok($$insert into customer_requests (contact_name, source) values ('X', 'carrier pigeon')$$, '23514', null, 'a known source');
select throws_ok($$insert into customer_requests (contact_name, status) values ('X', 'maybe')$$, '23514', null, 'a known status');
insert into customer_requests (customer_id, property_id, what_for) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Okapi pool cameras');
select cmp_ok((select max(request_number) from customer_requests), '>', (select min(request_number) from customer_requests), 'requests are numbered');

-- a walk booked on the schedule
select throws_ok($$insert into job_walks (title, visit_starts_at) values ('half', now())$$, '23514', null, 'a booking has a start and an end');
select throws_ok($$insert into job_walks (title, visit_starts_at, visit_ends_at) values ('back', now(), now() - interval '1 hour')$$, '23514', null, 'that ends after it starts');
select lives_ok($$insert into job_walks (title, site_address, visit_starts_at, visit_ends_at, visit_assignee_id)
  values ('Okapi walk', '12 Main St', now(), now() + interval '1 hour', '00000000-0000-0000-0000-00000000000d')$$, 'booked for a supervisor');

-- quick search
select is((select count(*)::int from quick_search('okapi') where kind = 'estimate'), 1, 'quick search finds the estimate by title');
select is((select count(*)::int from quick_search(:'n1'::text) where kind = 'estimate' and id = :'e1'), 1, 'and by its number');
select is((select count(*)::int from quick_search('E-' || :'n1') where kind = 'estimate' and id = :'e1'), 1, 'or E-number');
select is((select count(*)::int from quick_search('okapi') where kind = 'request'), 2, 'requests by what for and who called');
select is((select count(*)::int from quick_search('zebra') where kind = 'customer'), 1, 'customers by name');
select is((select count(*)::int from quick_search('okapi way') where kind = 'site'), 1, 'sites through search_sites');
select is((select count(*)::int from quick_search('o')), 0, 'one letter finds nothing');

-- ============ the walls ============
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from customer_requests) + (select count(*)::int from proposal_emails), 0, 'a supervisor reads no request and no email');
select throws_ok($$select * from quick_search('okapi')$$, '42501', null, 'and cannot quick-search');
select is((select count(*)::int from job_walks where visit_starts_at is not null), 1, 'but sees the walk booked on the board');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from customer_requests) + (select count(*)::int from proposal_emails) + (select count(*)::int from job_walks), 0,
  'a tech reads no request, no email and no walk');

select * from finish();
rollback;
