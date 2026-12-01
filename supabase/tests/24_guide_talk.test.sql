begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

-- Talk on a guide: review requests (anyone asks, the leads answer), This helped / This was wrong, and the crew's tips.

-- fixtures, as postgres: O = office, T and T2 = techs, S = supervisor
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'Sam', 'supervisor');

-- as O: G is published (its live version `live`); G2 has only a draft (`draft`)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select start_guide('Terminating Cat6', 'cabling') as live \gset
select publish_guide_revision(:'live');
select guide_id as g from guide_revisions where id = :'live' \gset
select start_guide('Not ready', 'company') as draft \gset
select guide_id as g2 from guide_revisions where id = :'draft' \gset

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into guide_reviews (guide_id, reason, body) values (%L, 'out_of_date', 'The new jack has no cap')$$, :'g'),
  'anyone asks for a review');
select throws_ok(format($$insert into guide_reviews (guide_id, reason) values (%L, 'other')$$, :'g'), '23514', null, '"other" needs words');
select throws_ok(format($$insert into guide_reviews (guide_id, reason, body) values (%L, 'out_of_date', 'costs $12 now')$$, :'g'),
  '23514', null, 'no prices in a review request');
select throws_ok(format($$insert into guide_reviews (guide_id, reason, body) values (%L, 'unsafe', 'x')$$, :'g2'),
  '42501', null, 'only on a published guide');
select id as v from guide_reviews \gset
select lives_ok(format($$insert into guide_files (guide_id, review_id, kind, file_name, storage_path)
  values (%L, %L, 'photo', 'jack.jpg', 'guides/' || %L || '/' || %L || '/f1-jack.jpg')$$, :'g', :'v', :'g', :'t'), 'the requester adds a photo');

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from guide_reviews where status = 'open'), 1, 'everyone sees the guide is under review');
select is((select count(*)::int from guide_files where review_id is not null), 1, 'and its photo');
select is_empty($$update guide_reviews set status = 'updated', reply = 'x' returning id$$, 'a tech cannot close it');
select throws_ok(format($$insert into guide_files (guide_id, review_id, kind, file_name, storage_path)
  values (%L, %L, 'photo', 'x.jpg', 'guides/' || %L || '/f2-x.jpg')$$, :'g', :'v', :'g'), '42501', null, 'nor add a photo to someone else''s request');
select throws_ok(format($$insert into notifications (to_leads, kind, guide_id, guide_review_id)
  values (true, 'guide_review_requested', %L, %L)$$, :'g', :'v'), '42501', null, 'nor announce someone else''s request');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(unread_notification_count(), 1, 'the office hears of it');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$update guide_reviews set status = 'no_change' where id = %L$$, :'v'), '23514', null, 'closing needs a reply');
select lives_ok(format($$update guide_reviews set status = 'updated', reply = 'Step 3 now shows the new jack' where id = %L$$, :'v'),
  'a supervisor closes it with a reply');
select throws_ok(format($$update guide_reviews set reply = 'more' where id = %L$$, :'v'), '42501', 'this review request is closed', 'closed is closed');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select detail, closed_by_name from notifications n join guide_reviews v on v.id = n.guide_review_id
                    where n.kind = 'guide_review_closed'$$,
  $$values ('updated', 'Sam')$$, 'the requester hears the answer');

-- feedback, as T
select lives_ok(format($$insert into guide_feedback (revision_id, guide_id, helpful) values (%L, %L, true)$$, :'live', :'g'), 'This helped');
select throws_ok(format($$insert into guide_feedback (revision_id, guide_id, helpful) values (%L, %L, false)$$, :'live', :'g'),
  '23505', null, 'one vote per person per version');
select lives_ok(format($$update guide_feedback set helpful = false where revision_id = %L$$, :'live'), 'a vote can change');

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into guide_feedback (revision_id, guide_id, helpful) values (:'live', :'g', true);
select is((select count(*)::int from guide_feedback), 1, 'a tech sees only their own vote');
select throws_ok(format($$insert into guide_feedback (revision_id, guide_id, helpful) values (%L, %L, true)$$, :'draft', :'g2'),
  '42501', null, 'not on a draft');

-- as S: the leads see every vote
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select results_eq($$select helpful from guide_feedback order by helpful$$, $$values (false), (true)$$, 'the leads count every vote');

-- Tips: c1 (T's), r1 (T2's reply to it), c2 (T2's, with T's reply r2), c3 (S's)
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set r1 '00000000-0000-0000-0000-0000000000c2'
\set c2 '00000000-0000-0000-0000-0000000000c3'
\set r2 '00000000-0000-0000-0000-0000000000c4'
\set c3 '00000000-0000-0000-0000-0000000000c5'

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into guide_comments (id, guide_id, body) values (%L, %L, 'Use the blue punch tool, it seats better')$$, :'c1', :'g'),
  'a tech leaves a tip');
-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select lives_ok(format($$insert into guide_comments (id, guide_id, parent_id, body) values (%L, %L, %L, 'Agreed')$$, :'r1', :'g', :'c1'), 'a reply');
select throws_ok(format($$insert into guide_comments (guide_id, parent_id, body) values (%L, %L, 'x')$$, :'g', :'r1'),
  '23514', null, 'one level of replies');
insert into guide_comments (id, guide_id, body) values (:'c2', :'g', 'Label the jack before you punch it');
-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into guide_comments (id, guide_id, parent_id, body) values (:'r2', :'g', :'c2', 'Good one');
select throws_ok(format($$insert into guide_comments (guide_id, body) values (%L, 'got it for $3')$$, :'g'), '23514', null, 'no prices in a tip');
select throws_ok(format($$insert into guide_comments (guide_id, body) values (%L, 'x')$$, :'g2'), '42501', null, 'tips are on published guides');
select lives_ok(format($$update guide_comments set body = 'Use the blue punch tool' where id = %L$$, :'c1'), 'the author edits within 15 minutes');
-- as postgres, with triggers off (the guard would refuse the clock change): the tip is 16 minutes old
reset role;
set local session_replication_role = replica;
update guide_comments set created_at = clock_timestamp() - interval '16 minutes' where id = :'c1';
set local session_replication_role = origin;
set local role authenticated;
select throws_ok(format($$update guide_comments set body = 'x' where id = %L$$, :'c1'), '42501', 'a tip can be changed for 15 minutes', 'not after');
select is_empty(format($$delete from guide_comments where id = %L returning id$$, :'c1'), 'nor deleted after');
-- as T2: row-level security leaves someone else's tip out of an update, so nothing changes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty(format($$update guide_comments set body = 'x' where id = %L returning id$$, :'c1'), 'nobody edits someone else''s tip');
select throws_ok(format($$delete from guide_comments where id = %L$$, :'c2'), '23503', null, 'a tip with replies is not deleted');
-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$update guide_comments set hidden_at = now() where id = %L$$, :'c1'), 'a supervisor hides a tip');
select is((select hidden_by_name from guide_comments where id = :'c1'), 'Sam', 'stamped with who hid it');
-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from guide_comments where id = :'c1'), 0, 'the crew no longer sees it');
-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from guide_comments where id = :'c1'), 1, 'its author still does');
-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$update guide_comments set body = 'x' where id = %L$$, :'c1'), '42501', null, 'a lead hides but never rewrites');
select lives_ok(format($$insert into guide_comments (id, guide_id, body) values (%L, %L, 'Label both ends')$$, :'c3', :'g'), 'a lead leaves a tip');
select lives_ok(format($$update guide_comments set body = 'Label both ends of every run' where id = %L$$, :'c3'),
  'a lead edits their own tip within 15 minutes');
select lives_ok(format($$update guide_comments set promoted_at = now() where id = %L$$, :'c2'), 'a lead sends a tip to the guide');
-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok(format($$update guide_comments set hidden_at = now() where id = %L$$, :'c2'), '42501', null, 'a tech cannot hide a tip');
select lives_ok(format($$insert into guide_files (guide_id, comment_id, kind, file_name, storage_path)
  values (%L, %L, 'photo', 'jack.jpg', 'guides/' || %L || '/' || %L || '/f3-jack.jpg')$$, :'g', :'c2', :'g', :'t2'), 'a tip''s author adds a photo');
-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into guide_files (guide_id, comment_id, kind, file_name, storage_path)
  values (%L, %L, 'photo', 'x.jpg', 'guides/' || %L || '/f4-x.jpg')$$, :'g', :'c2', :'g'), '42501', null, 'nor to someone else''s tip');
select is((select count(*)::int from guide_files where comment_id is not null), 1, 'everyone sees a shown tip''s photo');

reset role;
select * from finish();
rollback;
