begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

-- O = office, R = office whose access was removed (banned), E = office whose ban has run out
insert into auth.users (id, email, banned_until) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test', null),
  ('00000000-0000-0000-0000-00000000000b', 'r@example.test', now() + interval '100 years'),
  ('00000000-0000-0000-0000-00000000000c', 'e@example.test', now() - interval '1 minute');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'R', 'office'),
  ('00000000-0000-0000-0000-00000000000c', 'E', 'office');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(private.is_office(), true, 'office is office');
-- a removed person's unexpired token must not keep office rights until it runs out
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(private.is_office(), false, 'an office user whose access was removed is not office');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is(private.is_office(), true, 'a ban that has run out does not count');

select * from finish();
rollback;
