begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

-- The Field guide (Review Focus 6 and 8): anyone writes, only the office or a supervisor publishes, the live version is
-- never edited in place, an edit keeps the version it was based on, and no dollar figure gets in.

-- fixtures, as postgres: O = office, S = supervisor, T, T2 and T3 = techs
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set t3 '00000000-0000-0000-0000-00000000000e'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'),
  (:'s', 's@example.test'), (:'t3', 't3@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor'), (:'t3', 'T3', 'tech');

-- as T
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok($$select start_guide('Terminating Cat6', 'cabling')$$, 'a tech writes a guide');
select r.id as r1, r.guide_id as g1 from guide_revisions r where r.title = 'Terminating Cat6' \gset
-- as T2, O, S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from guide_revisions), 0, 'a draft is its author''s alone: not another tech');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from guide_revisions), 0, 'nor the office');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from guide_revisions), 0, 'nor a supervisor');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$update guide_revisions set title = 'Cat6 for $40' where id = %L$$, :'r1'), '23514', null,
                 'no prices in the field guide');
select lives_ok(format($$insert into guide_steps (revision_id, sort_order, body) values (%L, 1, 'Strip 2 inches of jacket')$$, :'r1'),
                'the author adds a step');
select throws_ok(format($$insert into guide_steps (revision_id, sort_order, body) values (%L, 2, 'Use the $ 5 punch tool')$$, :'r1'),
                 '23514', null, 'nor in a step');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok(format($$insert into guide_steps (revision_id, sort_order, body) values (%L, 3, 'Mine now')$$, :'r1'),
                 '42501', null, 'nobody else adds a step');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$update guide_revisions set author_name = 'Sam', created_at = '2001-01-01' where id = %L$$, :'r1'),
                'the author may send a new byline or birth time');
select is((select author_name <> 'Sam' and created_at > '2001-01-02' from guide_revisions where id = :'r1'), true,
          'but the database keeps the real ones');
select lives_ok(format($$update guide_revisions set status = 'submitted' where id = %L$$, :'r1'), 'the author submits it');
select isnt((select submitted_at from guide_revisions where id = :'r1'), null, 'and the time is stamped');
select throws_ok(format($$update guide_revisions set title = 'x' where id = %L$$, :'r1'), '42501', null, 'a submitted draft is frozen');
select lives_ok(format($$update guide_revisions set status = 'draft' where id = %L$$, :'r1'), 'the author can withdraw it');
update guide_revisions set status = 'submitted' where id = :'r1';

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from guide_revisions where status = 'submitted'), 1, 'the office sees what is waiting');
select throws_ok(format($$update guide_revisions set status = 'sent_back' where id = %L$$, :'r1'), '23514', null,
                 'sending back needs a note');
select throws_ok(format($$update guide_revisions set status = 'sent_back', decision_note = 'The jack is $4 cheaper at the other supplier' where id = %L$$, :'r1'),
                 '23514', null, 'nor in a lead''s decision note');
select lives_ok(format($$update guide_revisions set status = 'sent_back', decision_note = 'Add a photo of the punch-down' where id = %L$$, :'r1'),
                'the office sends it back');

-- as T: sees it sent back with the note, edits, resubmits
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format($$select status::text, decision_note from guide_revisions where id = %L$$, :'r1'),
                  $$values ('sent_back', 'Add a photo of the punch-down')$$, 'the author reads the note');
update guide_revisions set summary = 'Jack and patch panel terminations' where id = :'r1';
update guide_revisions set status = 'submitted' where id = :'r1';

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$select publish_guide_revision(%L)$$, :'r1'), 'a supervisor approves and publishes it');
select results_eq(format($$select status::text, decided_by_name, published_at is not null from guide_revisions where id = %L$$, :'r1'),
                  $$values ('published', 'S', true)$$, 'stamped with who approved it');
select is((select published_revision_id from guides where id = :'g1'), :'r1'::uuid, 'the guide shows that version');
-- as T3
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from guide_steps), 1, 'everyone reads a published guide''s steps');
-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$update guide_revisions set title = 'x' where status = 'published'$$, '42501', null, 'a published version is never edited');

-- as T2: an edit of the published guide
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select start_guide_revision(:'g1') as r2 \gset
select isnt(:'r2'::uuid, :'r1'::uuid, 'an edit is a new version');
select is(start_guide_revision(:'g1'), :'r2'::uuid, 'one working copy each');
select results_eq(format($$select step_key from guide_steps where revision_id = %L$$, :'r2'),
                  format($$select step_key from guide_steps where revision_id = %L$$, :'r1'), 'the steps carry over with their keys');
select is((select base_revision_id from guide_revisions where id = :'r2'), :'r1'::uuid, 'it remembers the version it edits');
select throws_ok(format($$select publish_guide_revision(%L)$$, :'r2'), '42501', null, 'a tech cannot publish, even their own');
select is((select status::text from guide_revisions where id = :'r1'), 'published', 'the published version stays live while an edit waits');
update guide_revisions set status = 'submitted' where id = :'r2';

-- as O: publish T2's edit; then O's own working copy cannot be shown
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select publish_guide_revision(:'r2');
-- published_at, not created_at: every row of this test shares one transaction time
select results_eq(format($$select status::text from guide_revisions where guide_id = %L order by published_at$$, :'g1'),
                  $$values ('superseded'), ('published')$$, 'the old version becomes history');
select start_guide_revision(:'g1') as r_o \gset
update guide_revisions set summary = 'Remember the punch-down photo note' where id = :'r_o';
select throws_ok(format($$update guides set published_revision_id = %L where id = %L$$, :'r_o', :'g1'), '23514',
                 'a guide can only show a published version', 'a guide can only show a published version');

-- T3 submits a new guide; O declines it with a reason
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select start_guide('Pulling fibre', 'cabling') as r3 \gset
update guide_revisions set status = 'submitted' where id = :'r3';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$update guide_revisions set status = 'declined', decision_note = 'We already have one' where id = %L$$, :'r3'),
                'the office declines with a reason');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select results_eq(format($$select status::text, decision_note from guide_revisions where id = %L$$, :'r3'),
                  $$values ('declined', 'We already have one')$$, 'the author reads why');
select throws_ok(format($$update guide_revisions set title = 'Pulling fibre, again' where id = %L$$, :'r3'), '42501', null,
                 'a declined version is closed');

-- the office's own guide
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select start_guide('Ladder safety', 'safety') as r4 \gset
select guide_id as g4 from guide_revisions where id = :'r4' \gset
insert into guide_steps (revision_id, sort_order, body) values (:'r4', 1, 'Three points of contact');
select lives_ok(format($$select publish_guide_revision(%L)$$, :'r4'), 'the office publishes its own guide straight away');

-- search
select results_eq($$select guide_id from search_guides('cat6 jacket')$$, format($$values (%L::uuid)$$, :'g1'),
                  'search finds a published guide by its words and its steps');
select is_empty($$select guide_id from search_guides('punch-down photo note')$$, 'a draft''s words are not found');

-- files, as T on a draft of their own
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide_revision(:'g1') as r5 \gset
select id as st5 from guide_steps where revision_id = :'r5' \gset
select lives_ok(format($$insert into guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path)
                         values (%L, %L, %L, 'photo', 's.jpg', 'guides/%s/%s/f1-s.jpg')$$, :'g1', :'r5', :'st5', :'g1', :'t'),
                'a photo on a step');
select throws_ok(format($$insert into guide_files (guide_id, revision_id, kind, file_name, storage_path)
                          values (%L, %L, 'photo', 's.jpg', 'guides/%s/f2-s.jpg')$$, :'g1', :'r5', :'g4'),
                 '42501', null, 'a file goes in its own guide''s folder');
select throws_ok(format($$insert into guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path)
                          values (%L, %L, %L, 'attachment', 'a.pdf', 'guides/%s/%s/f3-a.pdf')$$, :'g1', :'r5', :'st5', :'g1', :'t'),
                 '23514', null, 'a step holds photos only');

-- the next edit carries the photo on the same step
update guide_revisions set status = 'submitted' where id = :'r5';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select publish_guide_revision(:'r5');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select start_guide_revision(:'g1') as r6 \gset
select results_eq(format($$select f.storage_path, s.step_key from guide_files f join guide_steps s on s.id = f.step_id
                           where f.revision_id = %L$$, :'r6'),
                  format($$select f.storage_path, s.step_key from guide_files f join guide_steps s on s.id = f.step_id
                           where f.revision_id = %L$$, :'r5'),
                  'a new version keeps each step''s photos on that step');

-- O's working copy is based on r2, but T's edit (r5) was published since: publishing over it is refused until O says so
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select publish_guide_revision(%L)$$, :'r_o'), '55000', 'written against an older version',
                 'publishing over a newer edit asks first');
select is((select published_revision_id from guides where id = :'g1'), :'r5'::uuid, 'the newer edit stays live');
select lives_ok(format($$select publish_guide_revision(%L, true)$$, :'r_o'), 'and publishes when the lead says so');

-- notices (Review Focus 5): a submission tells the leads, a decision tells the author, a lead's own publish tells nobody
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select unread_notification_count() as o_before \gset
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select unread_notification_count() as s_before \gset
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select unread_notification_count() as t2_before \gset
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide('Fusion splicing', 'cabling') as rn \gset
update guide_revisions set status = 'submitted' where id = :'rn';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(unread_notification_count(), :o_before + 1, 'a submission reaches the office');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(unread_notification_count(), :s_before + 1, 'and every supervisor');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is(unread_notification_count(), :t2_before, 'but not another tech');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update guide_revisions set status = 'sent_back', decision_note = 'Name the splicer' where id = :'rn';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
update guide_revisions set status = 'submitted' where id = :'rn';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
update guide_revisions set status = 'declined', decision_note = 'Covered by Terminating Cat6' where id = :'rn';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide('Patch panel labels', 'cabling') as rp \gset
update guide_revisions set status = 'submitted' where id = :'rp';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select publish_guide_revision(:'rp');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format($$select detail from notifications where kind = 'guide_decided' and guide_revision_id in (%L, %L)
                           and recipient_id = auth.uid() order by created_at$$, :'rn', :'rp'),
                  $$values ('sent_back'), ('declined'), ('published')$$, 'the author hears the decision');

-- T2 submits their own; T cannot announce it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
update guide_revisions set status = 'submitted' where id = :'r6';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into notifications (to_leads, kind, guide_id, guide_revision_id) values (true, 'guide_submitted', %L, %L)$$,
                        :'g1', :'r6'), '42501', null, 'a tech cannot announce a submission that is not theirs');

reset role;
select is((select count(*)::int from notifications where guide_id = :'g4'), 0, 'a lead publishing their own guide tells nobody');

select * from finish();
rollback;
