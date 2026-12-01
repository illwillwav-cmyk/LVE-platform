begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

-- O = office; S = supervisor; T on J1's task at P1 (and on complete J3 at P1); T2 on J2's task at P2.
-- J1's material list has one camera line of 4.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St', 'Mesa');
insert into jobs (id, job_number, customer_id, property_id, title) values
  ('00000000-0000-0000-0000-000000001001', 97001, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J1'),
  ('00000000-0000-0000-0000-000000001002', 97002, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'J2'),
  ('00000000-0000-0000-0000-000000001003', 97003, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J3');
insert into tasks (id, job_id, title) values
  ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', 'General'),
  ('00000000-0000-0000-0000-000000002002', '00000000-0000-0000-0000-000000001002', 'General'),
  ('00000000-0000-0000-0000-000000002003', '00000000-0000-0000-0000-000000001003', 'General');
insert into task_assignees (task_id, job_id, user_id) values
  ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-000000002002', '00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-000000002003', '00000000-0000-0000-0000-000000001003', '00000000-0000-0000-0000-00000000000b');
insert into job_materials (id, job_id, description, quantity, device_type) values
  ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000001001', 'Dome camera', 4, 'camera');
-- J3 is complete: skip the closeout guard, as postgres, for the fixture only
set local session_replication_role = replica;
update jobs set status = 'complete', warranty_start = current_date where id = '00000000-0000-0000-0000-000000001003';
set local session_replication_role = origin;

-- as O: a PoE switch at each site and an NVR at P1
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into devices (id, property_id, device_type, label, location) values
  ('00000000-0000-0000-0000-000000005101', '00000000-0000-0000-0000-0000000000f1', 'poe_switch', 'SW-01', 'IDF 1'),
  ('00000000-0000-0000-0000-000000005102', '00000000-0000-0000-0000-0000000000f2', 'poe_switch', 'SW-01', 'MDF'),
  ('00000000-0000-0000-0000-000000005103', '00000000-0000-0000-0000-0000000000f1', 'nvr', 'NVR-01', 'IDF 1');

-- 1, 2. T records a camera on J1 against its material line
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok($$insert into devices (id, property_id, job_id, job_material_id, device_type, label, location)
  values ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001',
          '00000000-0000-0000-0000-000000003001', 'camera', 'CAM-01', 'Lobby')$$, 'a tech records a device on their job');
select is((select installed_by from devices where id = '00000000-0000-0000-0000-000000005001'),
  '00000000-0000-0000-0000-00000000000b'::uuid, 'installed_by is the tech');

-- 3-7. the wrong site, someone else's job, a complete job, an office-only status or warranty
select throws_ok($$insert into devices (property_id, job_id, location) values ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000001001', 'X')$$,
  '42501', null, 'a tech cannot record a device at another site than the job''s');
select throws_ok($$insert into devices (property_id, job_id, location) values ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000001002', 'X')$$,
  '42501', null, 'a tech cannot record on a job they are not on');
select throws_ok($$insert into devices (property_id, job_id, location) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001003', 'X')$$,
  '42501', null, 'a tech cannot record on a complete job');
select throws_ok($$insert into devices (property_id, job_id, location, status) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', 'X', 'removed')$$,
  '42501', null, 'a tech cannot record a removed device');
select throws_ok($$insert into devices (property_id, job_id, location, warranty_ends) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', 'X', '2030-01-01')$$,
  '42501', null, 'a tech cannot set the warranty date');

-- 8. T edits the descriptive and connection fields
select lives_ok($$update devices set label = 'CAM-02', location = 'Lobby NE', serial = 'Q1', mac = '00:40:8c:00:00:09', ip = '10.0.20.31/24',
  switch_id = '00000000-0000-0000-0000-000000005101', switch_port = 'Gi1/0/14', vlan = 20
  where id = '00000000-0000-0000-0000-000000005001'$$, 'a tech edits label, location, serial, MAC, IP, switch, port and VLAN');
-- 9-12. and nothing the office owns
select throws_ok($$update devices set status = 'removed' where id = '00000000-0000-0000-0000-000000005001'$$,
  '42501', 'only the office changes this', 'a tech cannot change status');
select throws_ok($$update devices set warranty_ends = '2030-01-01' where id = '00000000-0000-0000-0000-000000005001'$$,
  '42501', 'only the office changes this', 'a tech cannot change the warranty date');
select throws_ok($$update devices set job_id = '00000000-0000-0000-0000-000000001003' where id = '00000000-0000-0000-0000-000000005001'$$,
  '42501', 'only the office changes this', 'a tech cannot move a device to another job');
select throws_ok($$update devices set property_id = '00000000-0000-0000-0000-0000000000f2' where id = '00000000-0000-0000-0000-000000005001'$$,
  '42501', 'only the office changes this', 'a tech cannot move a device to another site');

-- 13-18. links stay at the site and point at the right type, as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$insert into devices (property_id, device_type, location, switch_id) values
  ('00000000-0000-0000-0000-0000000000f1', 'camera', 'Hall', '00000000-0000-0000-0000-000000005102')$$, '23503', null, 'a switch at another site is refused');
select throws_ok($$insert into devices (property_id, device_type, location, switch_id) values
  ('00000000-0000-0000-0000-0000000000f1', 'camera', 'Hall', '00000000-0000-0000-0000-000000005103')$$, '23514', 'that switch is not a PoE switch', 'an NVR is not a switch');
select throws_ok($$insert into devices (id, property_id, device_type, location, switch_id) values ('00000000-0000-0000-0000-000000005202',
  '00000000-0000-0000-0000-0000000000f1', 'poe_switch', 'Hall', '00000000-0000-0000-0000-000000005202')$$, '23514', null, 'a device is not its own switch');
select lives_ok($$insert into devices (id, property_id, device_type, location, switch_id, nvr_id) values ('00000000-0000-0000-0000-000000005201',
  '00000000-0000-0000-0000-0000000000f1', 'camera', 'Hall', '00000000-0000-0000-0000-000000005101', '00000000-0000-0000-0000-000000005103')$$,
  'a camera on the site''s switch and NVR');
select throws_ok($$update devices set vlan = 5000 where id = '00000000-0000-0000-0000-000000005201'$$, '23514', null, 'VLAN 5000 is refused');
delete from devices where id = '00000000-0000-0000-0000-000000005101';
select is((select switch_id from devices where id = '00000000-0000-0000-0000-000000005201'), null::uuid, 'deleting the switch clears the link');

-- 19. a tech deletes nothing
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
delete from devices;
select is((select count(*)::int from devices where id = '00000000-0000-0000-0000-000000005001'), 1, 'a tech''s delete removes nothing');

-- 20. O deletes a device with a photo: the file stays, unlinked
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
reset role;
insert into storage.objects (bucket_id, name) values
  ('job-files', 'sites/00000000-0000-0000-0000-0000000000f1/crew/00000000-0000-0000-0000-00000000000a/cam.jpg'),
  ('job-files', 'sites/00000000-0000-0000-0000-0000000000f1/office/x/sw.cfg');
set local role authenticated;
insert into site_files (id, property_id, kind, file_name, storage_path, device_id) values ('00000000-0000-0000-0000-000000006001',
  '00000000-0000-0000-0000-0000000000f1', 'crew', 'cam.jpg', 'sites/00000000-0000-0000-0000-0000000000f1/crew/00000000-0000-0000-0000-00000000000a/cam.jpg',
  '00000000-0000-0000-0000-000000005201');
delete from devices where id = '00000000-0000-0000-0000-000000005201';
select is((select device_id from site_files where id = '00000000-0000-0000-0000-000000006001'), null::uuid, 'deleting a device keeps its photo, unlinked');

-- 21-25. one active device per serial (case and spaces ignored), MAC and slot
insert into devices (id, property_id, location, serial) values ('00000000-0000-0000-0000-000000005301', '00000000-0000-0000-0000-0000000000f1', 'A', 'ab 12');
select throws_ok($$insert into devices (property_id, location, serial) values ('00000000-0000-0000-0000-0000000000f1', 'B', 'AB12')$$,
  '23505', null, 'the same serial twice is refused');
update devices set status = 'replaced' where id = '00000000-0000-0000-0000-000000005301';
select lives_ok($$insert into devices (property_id, location, serial) values ('00000000-0000-0000-0000-0000000000f1', 'B', 'AB12')$$,
  'a replaced device''s serial can be recorded again');
insert into devices (id, property_id, location, mac) values ('00000000-0000-0000-0000-000000005302', '00000000-0000-0000-0000-0000000000f1', 'A', '00:40:8c:aa:bb:cc');
select throws_ok($$insert into devices (property_id, location, mac) values ('00000000-0000-0000-0000-0000000000f1', 'B', '00408CAABBCC')$$,
  '23505', null, 'the same MAC twice is refused');
update devices set status = 'removed' where id = '00000000-0000-0000-0000-000000005302';
select lives_ok($$insert into devices (property_id, location, mac) values ('00000000-0000-0000-0000-0000000000f1', 'B', '00408CAABBCC')$$,
  'a removed device''s MAC can be recorded again');
insert into device_slots (id, job_id, job_material_id, device_type, label, location) values ('00000000-0000-0000-0000-000000004001',
  '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-000000003001', 'camera', 'CAM-05', 'E-201');
insert into devices (property_id, job_id, slot_id, location) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-000000004001', 'A');
select throws_ok($$insert into devices (property_id, job_id, slot_id, location) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-000000004001', 'B')$$,
  '23505', null, 'two active devices on one slot are refused');

-- 26, 27. Postgres checks a MAC and an IP
select throws_ok($$insert into devices (property_id, location, mac) values ('00000000-0000-0000-0000-0000000000f1', 'B', 'zz:zz')$$, '22P02', null, 'a bad MAC is refused');
select throws_ok($$insert into devices (property_id, location, ip) values ('00000000-0000-0000-0000-0000000000f1', 'B', '1.2.3')$$, '22P02', null, 'a bad IP is refused');

-- 28, 29. T2 reads P1's devices only once on an active job there
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from devices where property_id = '00000000-0000-0000-0000-0000000000f1'), 0, 'a tech on another site''s job reads no devices here');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into jobs (id, job_number, customer_id, property_id, title) values
  ('00000000-0000-0000-0000-000000001004', 97004, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J4');
insert into tasks (id, job_id, title) values ('00000000-0000-0000-0000-000000002004', '00000000-0000-0000-0000-000000001004', 'Service');
insert into task_assignees (task_id, job_id, user_id) values
  ('00000000-0000-0000-0000-000000002004', '00000000-0000-0000-0000-000000001004', '00000000-0000-0000-0000-00000000000c');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from devices where property_id = '00000000-0000-0000-0000-0000000000f1'),
  7, 'all seven: a tech on a later job at the site reads its devices');

-- 30-32. slots: crew on the job read them, nobody but the office writes them
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from device_slots where job_id = '00000000-0000-0000-0000-000000001001'), 1, 'a tech reads their job''s slots');
select throws_ok($$insert into device_slots (job_id, device_type) values ('00000000-0000-0000-0000-000000001001', 'camera')$$, '42501', null, 'a tech cannot add a slot');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from device_slots where job_id = '00000000-0000-0000-0000-000000001001'), 0, 'a tech not on the job reads none of its slots');

-- 33-36. history: a tech adds serviced, config changed and notes on their own active job only
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok($$insert into device_events (device_id, job_id, kind, body) values
  ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000001001', 'note', 'Cleaned lens')$$, 'a tech adds a note');
select is((select author_name from device_events where body = 'Cleaned lens'), 'T', 'the note is stamped with its author');
select throws_ok($$insert into device_events (device_id, job_id, kind) values
  ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000001001', 'rma_sent')$$, '42501', null, 'a tech cannot record an RMA');
select throws_ok($$insert into device_events (device_id, job_id, kind) values
  ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000001002', 'note')$$, '42501', null, 'a tech cannot add a note under someone else''s job');

-- 37, 38. the supervisor, while J1 is active
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select cmp_ok((select count(*)::int from devices where property_id = '00000000-0000-0000-0000-0000000000f1'), '>', 0, 'a supervisor reads an active job''s site devices');
select lives_ok($$insert into devices (property_id, job_id, location) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', 'Roof')$$,
  'a supervisor records a device on an active job');

-- 39. a site file cannot name a device at another site
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$insert into site_files (property_id, kind, file_name, storage_path, device_id) values ('00000000-0000-0000-0000-0000000000f1',
  'office', 'sw.cfg', 'sites/00000000-0000-0000-0000-0000000000f1/office/x/sw.cfg', '00000000-0000-0000-0000-000000005102')$$, '23503', null,
  'a site file cannot name another site''s device');

-- 40. warranty months stay within 20 years
reset role;
select throws_ok($$insert into items (name, warranty_months) values ('Cam', 300)$$, '23514', null, 'a 300-month warranty is refused');

-- 41-43. the triggers are not anon's, and a tech never reads another site's devices
select is(has_function_privilege('anon', 'private.check_device_links()', 'execute'), false, 'anon cannot run check_device_links');
select is(has_function_privilege('anon', 'private.guard_device_update()', 'execute'), false, 'anon cannot run guard_device_update');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from devices where property_id = '00000000-0000-0000-0000-0000000000f2'), 0, 'a tech at P1 reads no devices at P2');

-- 44. a tech fixes the type, make and model of a device they recorded
select lives_ok($$update devices set device_type = 'card_reader', manufacturer = 'HID', model = 'Signo 20'
  where id = '00000000-0000-0000-0000-000000005001'$$, 'a tech edits type, make and model');

-- 45-48. only the office backdates: a tech's install date and history date are today
select lives_ok($$insert into devices (id, property_id, job_id, location, installed_on, created_at) values ('00000000-0000-0000-0000-000000005401',
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001', 'Back door', '2015-01-01', '2015-01-01')$$, 'a tech records a device');
select is((select array[installed_on::text, (created_at > now() - interval '1 minute')::text] from devices where id = '00000000-0000-0000-0000-000000005401'),
  array[((now() at time zone 'America/Phoenix')::date)::text, 'true'], 'a tech''s install date of 2015-01-01 is stored as today');
insert into device_events (id, device_id, job_id, kind, body, happened_on, created_at) values ('00000000-0000-0000-0000-000000007001',
  '00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000001001', 'note', 'Old', '2001-01-01', '2001-01-01');
select is((select array[happened_on::text, (created_at > now() - interval '1 minute')::text] from device_events where id = '00000000-0000-0000-0000-000000007001'),
  array[((now() at time zone 'America/Phoenix')::date)::text, 'true'], 'a tech''s note dated 2001-01-01 is stored as today');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into devices (id, property_id, location, installed_on) values ('00000000-0000-0000-0000-000000005402',
  '00000000-0000-0000-0000-0000000000f1', 'Attic', '2015-01-01');
select is((select installed_on from devices where id = '00000000-0000-0000-0000-000000005402'), '2015-01-01'::date, 'the office can record an older install date');
reset role;
select is(has_function_privilege('anon', 'private.stamp_device_today()', 'execute'), false, 'anon cannot run stamp_device_today');

select * from finish();
rollback;
