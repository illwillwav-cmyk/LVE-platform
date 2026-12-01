begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- a full customer: every contact, billing, tags, custom fields, lead details, links
select results_eq($$select * from apply_customer_sync(
  '[{"jobber_id":"c1","name":"Arizona Gold","company_name":"Arizona Gold","email":"a@x.test","phone":"480","is_archived":false,
     "details":{"first_name":"Dee","last_name":"Ward","is_company":true,"is_lead":false,"lead_source":"Referral",
       "emails":[{"address":"a@x.test","label":"Main","primary":true},{"address":"b@x.test","label":"Billing","primary":false}],
       "phones":[{"number":"480","label":"Main","primary":true,"sms_allowed":false}],
       "billing_street1":"1129 S Oakland","billing_street2":"Suite 101","billing_city":"Mesa","billing_province":"AZ",
       "billing_postal_code":"85206","billing_country":"US","tags":["HOA","Net 30"],
       "custom_fields":[{"label":"Gate code","value":"#1234"}],"jobber_url":"https://secure.getjobber.com/clients/1",
       "jobber_updated_at":"2025-04-19T22:48:05Z"}}]',
  '[{"jobber_id":"s1","customer_jobber_id":"c1","street1":"4311 E Baseline","street2":"101a","city":"Gilbert","province":"AZ",
     "postal_code":"85234","country":"US",
     "details":{"name":"Gilbert office","is_billing":false,"custom_fields":[{"label":"Panel","value":"Garage"}],"jobber_url":"u"}}]')$$,
  $$values (1, 1, 0)$$, 'a full customer and site save');
select is((select jsonb_array_length(emails) from customers where jobber_id = 'c1'), 2, 'every email is kept');
select is((select email from customers where jobber_id = 'c1'), 'a@x.test', 'the primary email is still in email');
select is((select tags from customers where jobber_id = 'c1'), array['HOA','Net 30'], 'tags');
select is((select billing_city || ' ' || lead_source || ' ' || first_name from customers where jobber_id = 'c1'), 'Mesa Referral Dee', 'billing, lead source, contact name');
select is((select custom_fields->0->>'value' from customers where jobber_id = 'c1'), '#1234', 'custom fields');
select is((select name || ' ' || (custom_fields->0->>'value') from properties where jobber_id = 's1'), 'Gilbert office Garage', 'site name and custom fields');

-- a sync that could not read the details (no "details") renames but keeps what is saved
select is((select customers from apply_customer_sync(
  '[{"jobber_id":"c1","name":"AZ Gold","company_name":"Arizona Gold","email":"a@x.test","phone":"480","is_archived":false}]',
  '[{"jobber_id":"s1","customer_jobber_id":"c1","street1":"4311 E Baseline","street2":"101a","city":"Gilbert","province":"AZ","postal_code":"85234","country":"US"}]')), 1,
  'a payload without details still saves');
select is((select name || ' ' || array_to_string(tags, ',') from customers where jobber_id = 'c1'), 'AZ Gold HOA,Net 30', 'and keeps the saved details');
select is((select name from properties where jobber_id = 's1'), 'Gilbert office', 'and the site''s');
select throws_ok($$update customers set emails = '{"a":1}' where jobber_id = 'c1'$$, '23514', null, 'contacts are a list');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$select * from apply_customer_sync('[{"jobber_id":"x"}]', '[]')$$, '42501', null, 'a tech cannot sync');

select * from finish();
rollback;
