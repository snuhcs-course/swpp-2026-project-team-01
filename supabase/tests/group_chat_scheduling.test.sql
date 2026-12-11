-- Group chat scheduling schema (group-chat-scheduling task 2.1): the Data API
-- roles reach neither new table, which enable row-level security; a KakaoTalk
-- user ID hash maps to one account, an account holds one claimed identity, a
-- linked identity names an active KakaoTalk binding of its own account, ends
-- with it and goes with the account; hashes and counts keep their form; a room
-- holds one start or meeting that is not over, bound or detached; a claim link
-- is spent once; one painted answer per edit token; and room bindings are
-- deleted 30 days after they end. A meeting with no host (design 12) keeps an
-- organizer, has no event even when booked, has participant requests with no
-- host, options with no place, and is deleted with its requests 30 days after
-- its range ends; a participation has a host exactly when its meeting has one.
-- Everything runs in a rolled-back transaction.
begin;

create extension if not exists pgtap with schema extensions;

select plan(70);

select is_empty(
  $$
    select r.rolname || ':' || t.name from pg_roles r
    cross join (values ('app.kakaotalk_identities'), ('app.kakaotalk_room_meetings')) as t(name)
    where r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, t.name, 'select, insert, update, delete, truncate, references, trigger')
  $$,
  'anon and authenticated hold no privilege on the identity and room meeting tables'
);

select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('app.kakaotalk_identities'::regclass, 'app.kakaotalk_room_meetings'::regclass)),
  'the identity and room meeting tables enable row-level security'
);

insert into app.host_accounts (id) values
  ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2'), ('00000000-0000-4000-8000-0000000000c3'),
  ('00000000-0000-4000-8000-0000000000c4'), ('00000000-0000-4000-8000-0000000000c5'), ('00000000-0000-4000-8000-0000000000c6');
insert into app.imessage_bindings (id, host_account_id, channel, sender_hash, sender_ciphertext, sealed_key_id) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000c1', 'kakaotalk', repeat('1', 64), 'sealed', 'k'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000c2', 'kakaotalk', repeat('2', 64), 'sealed', 'k'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000c4', 'whatsapp', repeat('6', 64), 'sealed', 'k'),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000c5', 'kakaotalk', repeat('7', 64), 'sealed', 'k'),
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000c6', 'kakaotalk', repeat('9', 64), 'sealed', 'k');
insert into app.imessage_bindings (id, host_account_id, channel, sender_hash, sealed_key_id, state, ended_at)
values ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-0000000000c5', 'kakaotalk', repeat('8', 64), 'k', 'unlinked', now());

-- Identities

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
     values (repeat('1', 64), '00000000-0000-4000-8000-0000000000c4', 'linked', '00000000-0000-4000-8000-0000000000b5') $$,
  '23503', null, 'a linked identity cannot name another host''s binding'
);

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
     values (repeat('2', 64), '00000000-0000-4000-8000-0000000000c4', 'linked', '00000000-0000-4000-8000-0000000000b3') $$,
  '23514', 'A linked KakaoTalk identity needs an active KakaoTalk binding.', 'a linked identity cannot name a binding of another channel'
);

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
     values (repeat('3', 64), '00000000-0000-4000-8000-0000000000c5', 'linked', '00000000-0000-4000-8000-0000000000b6') $$,
  '23514', 'A linked KakaoTalk identity needs an active KakaoTalk binding.', 'a linked identity cannot name an unlinked binding'
);

insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
values (repeat('4', 64), '00000000-0000-4000-8000-0000000000c6', 'linked', '00000000-0000-4000-8000-0000000000b7');

select throws_ok(
  $$ update app.kakaotalk_identities set host_account_id = '00000000-0000-4000-8000-0000000000c4' where user_hash = repeat('4', 64) $$,
  '23503', null, 'a linked identity cannot move to another account without that account''s binding'
);

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind) values ('93652019', '00000000-0000-4000-8000-0000000000c1', 'claimed') $$,
  '23514', null, 'a user ID is kept only as a 64-digit hash'
);

insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
values (repeat('a', 64), '00000000-0000-4000-8000-0000000000c1', 'linked', '00000000-0000-4000-8000-0000000000b1');

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
     values (repeat('a', 64), '00000000-0000-4000-8000-0000000000c2', 'claimed') $$,
  '23505', null, 'a user ID hash maps to one account'
);

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
     values (repeat('b', 64), '00000000-0000-4000-8000-0000000000c1', 'linked') $$,
  '23514', null, 'a linked identity names its binding'
);

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
     values (repeat('b', 64), '00000000-0000-4000-8000-0000000000c3', 'claimed', '00000000-0000-4000-8000-0000000000b2') $$,
  '23514', null, 'a claimed identity names no binding'
);

insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
values (repeat('c', 64), '00000000-0000-4000-8000-0000000000c3', 'claimed');

select throws_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
     values (repeat('d', 64), '00000000-0000-4000-8000-0000000000c3', 'claimed') $$,
  '23505', null, 'an account holds one claimed identity'
);

select lives_ok(
  $$ insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
     values (repeat('d', 64), '00000000-0000-4000-8000-0000000000c1', 'claimed') $$,
  'an account with a linked identity may hold one claimed identity besides'
);

insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
values (repeat('e', 64), '00000000-0000-4000-8000-0000000000c2', 'linked', '00000000-0000-4000-8000-0000000000b2');

update app.imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null
where id = '00000000-0000-4000-8000-0000000000b1';

select is(
  (select array_agg(user_hash order by user_hash) from app.kakaotalk_identities where host_account_id = '00000000-0000-4000-8000-0000000000c1'),
  array[repeat('d', 64)],
  'unlinking a binding ends the linked identity it gave, and keeps the account''s claimed one'
);

update app.imessage_bindings set state = 'active', hours_question_sent_at = now() where id = '00000000-0000-4000-8000-0000000000b2';

select ok(
  exists (select 1 from app.kakaotalk_identities where user_hash = repeat('e', 64)),
  'a write that leaves the binding active keeps its linked identity'
);

select lives_ok(
  $$ delete from app.imessage_bindings where id = '00000000-0000-4000-8000-0000000000b2' $$,
  'a binding that gave a linked identity can be deleted'
);

select ok(
  not exists (select 1 from app.kakaotalk_identities where user_hash = repeat('e', 64)),
  'deleting a binding deletes its linked identity'
);

delete from app.host_accounts where id = '00000000-0000-4000-8000-0000000000c3';

select ok(
  not exists (select 1 from app.kakaotalk_identities where user_hash = repeat('c', 64)),
  'identities go with the account'
);

-- Room starts and bindings

insert into app.kakaotalk_groups (id, room_hash, room_ciphertext, sealed_key_id) values
  ('00000000-0000-4000-8000-0000000000e1', repeat('3', 64), 'sealed', 'k'),
  ('00000000-0000-4000-8000-0000000000e2', repeat('4', 64), 'sealed', 'k');
insert into app.group_meetings
  (id, host_account_id, purpose, duration_minutes, range_start, range_end, timezone, language, participant_limit, link_hash, link_ciphertext, link_key_id, organizer_hash)
values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000c1', 'Kickoff', 60, '2026-12-01', '2026-12-05', 'Asia/Seoul', 'ko', 4,
   repeat('5', 64), 'sealed', 'k', repeat('f', 64)),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000c1', 'Kickoff', 60, '2026-12-01', '2026-12-05', 'Asia/Seoul', 'ko', 4,
   repeat('6', 64), 'sealed', 'k', repeat('f', 64));

select throws_ok(
  $$ update app.group_meetings set organizer_hash = 'caller' where id = '00000000-0000-4000-8000-0000000000a1' $$,
  '23514', null, 'a meeting''s organizer is a 64-digit hash'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e2', '93652019', now() + interval '1 hour') $$,
  '23514', null, 'a start''s organizer is a 64-digit hash'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, purpose, duration_minutes, range_start, range_end, participant_limit, claim_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e2', repeat('9', 64), 'Kickoff', 60, '2026-12-01', '2026-12-02', 3, 'token', now() + interval '1 day') $$,
  '23514', null, 'a claim link is kept only as a 64-digit hash'
);

select throws_ok(
  $$ update app.kakaotalk_groups set member_count = 0, member_count_at = now() where id = '00000000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'a room counts at least one member, the account'
);

select throws_ok(
  $$ update app.kakaotalk_groups set member_count = 10001, member_count_at = now() where id = '00000000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'a room counts at most 10,000 members'
);

select throws_ok(
  $$ update app.kakaotalk_groups set member_count = 5 where id = '00000000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'a room''s count has the time it arrived'
);

select lives_ok(
  $$ update app.kakaotalk_groups set member_count = 5, member_count_at = now(), open_chat = false where id = '00000000-0000-4000-8000-0000000000e1' $$,
  'a room keeps its latest count and whether it is an open chat'
);

-- A pending start: the caller, the terms so far, its lapse.
insert into app.kakaotalk_room_meetings (id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, duration_minutes, expires_at)
values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', repeat('f', 64), 'sealed', 'k', 120, now() + interval '1 hour');

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e1', repeat('9', 64), now() + interval '1 hour') $$,
  '23505', null, 'a room holds one start'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, expires_at)
     values ('00000000-0000-4000-8000-0000000000e2', now() + interval '1 hour') $$,
  '23514', null, 'a start names its organizer'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set claim_hash = repeat('7', 64), claim_ciphertext = 'sealed'
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', null, 'a start gets a claim link only with every term'
);

update app.kakaotalk_room_meetings
set purpose = 'Kickoff', range_start = '2026-12-01', range_end = '2026-12-05', participant_limit = 4,
    claim_hash = repeat('7', 64), claim_ciphertext = 'sealed', expires_at = now() + interval '24 hours'
where id = '00000000-0000-4000-8000-0000000000f1';

select throws_ok(
  $$ update app.kakaotalk_room_meetings set host_account_id = '00000000-0000-4000-8000-0000000000c1', claimed_at = now()
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', null, 'a claim drops the sealed copy of its link'
);

select lives_ok(
  $$ update app.kakaotalk_room_meetings
     set host_account_id = '00000000-0000-4000-8000-0000000000c1', claimed_at = now(), claim_ciphertext = null,
         expires_at = now() + interval '7 days'
     where id = '00000000-0000-4000-8000-0000000000f1' and claimed_at is null $$,
  'the first claim records the claiming account'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set host_account_id = '00000000-0000-4000-8000-0000000000c2', claimed_at = now()
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', 'The claim link was already used.', 'a claim link cannot be spent twice'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set claim_hash = repeat('8', 64), claimed_at = null
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', 'The claim link was already used.', 'a spent claim link cannot be re-armed'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, purpose, duration_minutes, range_start, range_end, participant_limit, claim_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e2', repeat('9', 64), 'Again', 60, '2026-12-01', '2026-12-02', 3, repeat('7', 64), now() + interval '1 day') $$,
  '23505', null, 'a claim token hash names one start'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set group_meeting_id = '00000000-0000-4000-8000-0000000000a1', bound_at = now(), expires_at = null
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', null, 'a binding holds none of its start''s terms or its organizer''s hash'
);

-- The meeting is created: the row becomes its binding, keeping the spent
-- claim and the organizer's sealed name (design 27).
select lives_ok(
  $$ update app.kakaotalk_room_meetings
     set group_meeting_id = '00000000-0000-4000-8000-0000000000a1', bound_at = now(), expires_at = null, organizer_hash = null,
         purpose = null, duration_minutes = null, range_start = null, range_end = null, participant_limit = null
     where id = '00000000-0000-4000-8000-0000000000f1' $$,
  'a live binding keeps its organizer''s sealed name'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e1', repeat('9', 64), now() + interval '1 hour') $$,
  '23505', null, 'a room with a bound meeting takes no start'
);

update app.kakaotalk_room_meetings set detached_at = now() where id = '00000000-0000-4000-8000-0000000000f1';

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, organizer_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000e1', repeat('9', 64), now() + interval '1 hour') $$,
  '23505', null, 'a room with a detached meeting takes no start'
);

select throws_ok(
  $$ insert into app.kakaotalk_room_meetings (group_id, group_meeting_id, bound_at)
     values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a1', now()) $$,
  '23505', null, 'a meeting has one room'
);

select lives_ok(
  $$ update app.kakaotalk_room_meetings set detached_at = now() - interval '1 minute' where id = '00000000-0000-4000-8000-0000000000f1' $$,
  'a detached binding keeps its organizer''s sealed name'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set ended_at = now() where id = '00000000-0000-4000-8000-0000000000f1' $$,
  '23514', null, 'an ended binding holds no organizer name'
);

update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null where id = '00000000-0000-4000-8000-0000000000f1';

select lives_ok(
  $$ insert into app.kakaotalk_room_meetings (id, group_id, organizer_hash, expires_at)
     values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', repeat('9', 64), now() + interval '1 hour') $$,
  'a room whose meeting ended takes a new start'
);

select throws_ok(
  $$ update app.kakaotalk_room_meetings set ended_at = now() where id = '00000000-0000-4000-8000-0000000000f2' $$,
  '23514', null, 'a start is deleted, never ended'
);

-- Retention: bindings go 30 days after they end.
insert into app.kakaotalk_room_meetings (id, group_id, group_meeting_id, bound_at, ended_at)
values ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a2',
        now() - interval '40 days', now() - interval '29 days');
update app.kakaotalk_room_meetings set ended_at = now() - interval '31 days' where id = '00000000-0000-4000-8000-0000000000f1';

select is(
  (select deleted from app.cleanup_retained_records(1000) where rule = 'kakaotalk_room_bindings'),
  1,
  'the retention pass deletes one binding that ended over 30 days ago'
);

select is(
  (select array_agg(id order by id) from app.kakaotalk_room_meetings
   where id in ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3')),
  array['00000000-0000-4000-8000-0000000000f2'::uuid, '00000000-0000-4000-8000-0000000000f3'::uuid],
  'a binding that ended under 30 days ago and a live start stay'
);

-- Painted answers

select lives_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '민지', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', repeat('a', 64)) $$,
  'a painted answer is a participant request with a typed name and no email'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '민지 again', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', repeat('a', 64)) $$,
  '23505', null, 'an edit token holds one painted answer'
);

-- A painted answer may hold an address its member typed for the meeting's
-- invitation (design 20), never a confirmed one, and the one-address index
-- leaves painted answers out, so a typed address blocks nobody.
select lives_ok(
  $$ insert into app.requests (id, host_account_id, requester_name, contact_email, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000c1', '서준', 'seojun@example.test',
             '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', repeat('e', 64)) $$,
  'a painted answer may hold the address its member typed'
);

select lives_ok(
  $$ insert into app.requests (id, host_account_id, requester_name, contact_email, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000f8', '00000000-0000-4000-8000-0000000000c1', '하준', 'SeoJun@example.test',
             '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', repeat('f', 64)) $$,
  'two painted answers may type one address: the one-address index leaves them out'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, contact_email, contact_confirmed_email, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '서준', 'other@example.test', 'other@example.test', '9999-12-31T00:00:00Z',
             '00000000-0000-4000-8000-0000000000a1', repeat('9', 64)) $$,
  '23514', null, 'a painted answer''s typed address is never confirmed'
);

delete from app.requests where id in ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-0000000000f8');

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '서준', '9999-12-31T00:00:00Z', repeat('b', 64)) $$,
  '23514', null, 'a painted answer belongs to a group meeting'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '서준', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', 'device-token') $$,
  '23514', null, 'an edit token is kept only as a 64-digit hash'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id)
     values ('00000000-0000-4000-8000-0000000000c1', '서준', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1') $$,
  '23514', null, 'any other identified participant still has an email'
);

-- A meeting with no host (design 12)

select throws_ok(
  $$ insert into app.group_meetings
       (host_account_id, purpose, duration_minutes, range_start, range_end, timezone, language, participant_limit, link_hash, link_ciphertext, link_key_id)
     values (null, '모임', 60, '2026-12-01', '2026-12-14', 'Asia/Seoul', 'ko', 6, repeat('7', 64), 'sealed', 'k') $$,
  '23514', null, 'a meeting with no host keeps its organizer'
);

insert into app.group_meetings
  (id, host_account_id, purpose, duration_minutes, range_start, range_end, timezone, language, participant_limit, link_hash, link_ciphertext, link_key_id, organizer_hash)
values
  ('00000000-0000-4000-8000-0000000000a3', null, '모임', 60, '2026-12-01', '2026-12-14', 'Asia/Seoul', 'ko', 6, repeat('8', 64), 'sealed', 'k', repeat('e', 64)),
  ('00000000-0000-4000-8000-0000000000a4', null, '모임', 60, current_date - 31, current_date - 31, 'Asia/Seoul', 'ko', 6, repeat('9', 64), 'sealed', 'k', repeat('e', 64)),
  ('00000000-0000-4000-8000-0000000000a5', null, '모임', 60, current_date - 29, current_date - 29, 'Asia/Seoul', 'ko', 6, repeat('a', 64), 'sealed', 'k', repeat('e', 64));

select throws_ok(
  $$ update app.group_meetings set calendar_id = 'primary' where id = '00000000-0000-4000-8000-0000000000a3' $$,
  '23514', null, 'a meeting with no host has no calendar'
);

select throws_ok(
  $$ update app.group_meetings set event_id = 'abcde' where id = '00000000-0000-4000-8000-0000000000a3' $$,
  '23514', null, 'a meeting with no host has no event'
);

select throws_ok(
  $$ update app.group_meetings set choice_attempt = gen_random_uuid(), choice_started_at = now() where id = '00000000-0000-4000-8000-0000000000a3' $$,
  '23514', null, 'a meeting with no host holds no choice in flight'
);

select lives_ok(
  $$ insert into app.group_meeting_options (group_meeting_id, position, mode, starts_at, ends_at)
     values ('00000000-0000-4000-8000-0000000000a3', 1, 'unplaced', '2026-12-05T10:00:00Z', '2026-12-05T11:00:00Z') $$,
  'an option of a meeting with no host has a time and no place'
);

select throws_ok(
  $$ insert into app.group_meeting_options (group_meeting_id, position, mode, place, starts_at, ends_at)
     values ('00000000-0000-4000-8000-0000000000a3', 2, 'unplaced', '신촌역', '2026-12-05T12:00:00Z', '2026-12-05T13:00:00Z') $$,
  '23514', null, 'an option with no place holds none'
);

select lives_ok(
  $$ update app.group_meetings set state = 'booked', closed_at = now(), chosen_position = 1, booked_at = now()
     where id = '00000000-0000-4000-8000-0000000000a3' $$,
  'a meeting with no host is booked with no event'
);

select throws_ok(
  $$ update app.group_meetings set state = 'booked', closed_at = now(), chosen_position = 1, booked_at = now()
     where id = '00000000-0000-4000-8000-0000000000a1' $$,
  '23514', null, 'a meeting with a host is booked only with its event'
);

select lives_ok(
  $$ insert into app.requests (id, host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000d1', null, '지우', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a4', repeat('c', 64)) $$,
  'a participant of a meeting with no host has no host'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, contact_email, expires_at)
     values (null, '지우', 'jiwoo@example.test', now() + interval '1 day') $$,
  '23514', null, 'any other request has a host'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values ('00000000-0000-4000-8000-0000000000c1', '지우', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a4', repeat('d', 64)) $$,
  '23514', 'A group participant has a host exactly when its group meeting has one.', 'a participation of a meeting with no host has no host'
);

select throws_ok(
  $$ insert into app.requests (host_account_id, requester_name, expires_at, group_meeting_id, edit_token_hash)
     values (null, '지우', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a1', repeat('e', 64)) $$,
  '23514', 'A group participant has a host exactly when its group meeting has one.', 'a participation of a hosted meeting has a host'
);

select throws_ok(
  $$ update app.requests set group_meeting_id = '00000000-0000-4000-8000-0000000000a1' where id = '00000000-0000-4000-8000-0000000000d1' $$,
  '23514', 'A group participant has a host exactly when its group meeting has one.', 'a participation cannot move to a meeting whose host differs in kind'
);

select throws_ok(
  $$ insert into app.request_creations (source_hash, host_account_id) values ('source', null) $$,
  '23514', null, 'a request creation with no host names the organizer'
);

select lives_ok(
  $$ insert into app.request_creations (source_hash, host_account_id, organizer_hash) values ('source', null, repeat('e', 64)) $$,
  'a participation of a meeting with no host is counted by its organizer'
);

select throws_ok(
  $$ insert into app.requester_oauth_transactions (state_hash, binding_hash, verifier_ciphertext, verifier_key_id, purpose, host_account_id, intake_id)
     values ('s1', 'b1', 'v', 'k', 'intake', null, gen_random_uuid()) $$,
  '23514', null, 'a consent round trip has no host only for a request'
);

-- Account deletion: a participation of a meeting with no host that the account joined is closed with its sent requests.
insert into app.host_accounts (id) values ('00000000-0000-4000-8000-0000000000c7');
insert into app.requests (id, host_account_id, state, requester_name, contact_email, expires_at, group_meeting_id)
values ('00000000-0000-4000-8000-0000000000d2', null, 'gathering', '참가자', 'joiner@example.test', '9999-12-31T00:00:00Z', '00000000-0000-4000-8000-0000000000a5');
insert into app.requester_host_profiles (request_id, host_account_id) values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000c7');
do $$ begin perform * from app.operator_delete_host('00000000-0000-4000-8000-0000000000c7', 'test', 'hostless participation', 'local'); end $$;

select ok(
  (select payload -> 'requestIds' ? '00000000-0000-4000-8000-0000000000d2' from app.jobs
   where kind = 'account_requests_close' and dedupe_key = 'account:00000000-0000-4000-8000-0000000000c7'),
  'deleting an account closes its participation in a meeting with no host'
);

-- Retention: a meeting with no host goes, with its requests, 30 days after its range ends.
insert into app.kakaotalk_room_meetings (id, group_id, group_meeting_id, bound_at)
values ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a4', now() - interval '40 days');

select is(
  (select deleted from app.cleanup_retained_records(1000) where rule = 'hostless_group_meetings'),
  1,
  'the retention pass deletes the meeting with no host whose range ended over 30 days ago'
);

select is(
  (select array[
     exists (select 1 from app.group_meetings where id = '00000000-0000-4000-8000-0000000000a4'),
     exists (select 1 from app.requests where id = '00000000-0000-4000-8000-0000000000d1'),
     exists (select 1 from app.kakaotalk_room_meetings where id = '00000000-0000-4000-8000-0000000000f4'),
     exists (select 1 from app.group_meetings where id = '00000000-0000-4000-8000-0000000000a5'),
     exists (select 1 from app.group_meetings where id = '00000000-0000-4000-8000-0000000000a1')
   ]),
  array[false, false, false, true, true],
  'its requests and binding go with it, and a meeting whose range ended under 30 days ago, or with a host, stays'
);

select * from finish();
rollback;
