-- Host email delegation schema (host-email-cc tasks 2.1 and 2.2): the Data API
-- roles reach none of the email meeting tables, each enables row-level
-- security, a thread holds one meeting, a reply names a request or a meeting
-- but never both, and the retention cleanup deletes a meeting 30 days after it
-- stopped, expired, was cancelled or its event ended, while an agreement
-- outlives the deletion of the receipt it came from. Everything runs in a
-- rolled-back transaction.
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

select is_empty(
  $$
    select r.rolname || ' on ' || t.name
    from unnest(array['email_meetings', 'email_meeting_people', 'email_meeting_offers', 'email_meeting_agreements', 'email_meeting_inputs']) as t(name)
    cross join pg_roles r
    where r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, ('app.' || t.name)::regclass, 'select, insert, update, delete, truncate, references, trigger')
  $$,
  'anon and authenticated hold no privilege on the email meeting tables'
);

select is_empty(
  $$
    select t.name
    from unnest(array['email_meetings', 'email_meeting_people', 'email_meeting_offers', 'email_meeting_agreements', 'email_meeting_inputs']) as t(name)
    join pg_class c on c.oid = ('app.' || t.name)::regclass
    where not c.relrowsecurity
  $$,
  'every email meeting table enables row-level security'
);

insert into app.host_accounts (id) values ('00000000-0000-4000-8000-0000000000b1');

-- Five meetings: open, stopped 31 days ago, expired 31 days ago, cancelled 31
-- days ago, and booked with an event that ended 31 days ago; plus a recent
-- stop and a recent event, which stay.
insert into app.email_meetings
  (id, host_account_id, inbox_id, thread_id, state, sealed_key_id, duration_minutes, range_start, range_end, timezone, latest_message_id,
   ended_at, settled_offer_id, event_id, booked_start, booked_end, booked_at)
values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_open', 'offering', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m1@x>', null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_stopped', 'stopped', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m2@x>', now() - interval '31 days', null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_expired', 'expired', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m3@x>', now() - interval '31 days', null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_cancelled', 'cancelled', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m4@x>', now() - interval '31 days', null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_booked', 'booked', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m5@x>', null, gen_random_uuid(), '0000000000000000000000000000d5000', now() - interval '32 days', now() - interval '31 days', now() - interval '40 days'),
  ('00000000-0000-4000-8000-0000000000d6', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_recent', 'stopped', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m6@x>', now() - interval '29 days', null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000000d7', '00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_recent_event', 'booked', 'k', 30, current_date, current_date + 14, 'Asia/Seoul', '<m7@x>', null, gen_random_uuid(), '0000000000000000000000000000d7000', now() - interval '2 days', now() - interval '1 day', now() - interval '5 days');

select throws_ok(
  $$ insert into app.email_meetings (host_account_id, inbox_id, thread_id, sealed_key_id, duration_minutes, range_start, range_end, timezone, latest_message_id)
     values ('00000000-0000-4000-8000-0000000000b1', 'inbox@example.test', 'thr_open', 'k', 30, current_date, current_date + 1, 'Asia/Seoul', '<mx@x>') $$,
  '23505', null, 'a thread holds one meeting'
);

select throws_ok(
  $$ update app.email_meetings set state = 'stopped' where id = '00000000-0000-4000-8000-0000000000d1' $$,
  '23514', null, 'a stopped meeting records when it ended'
);

select throws_ok(
  $$ update app.email_meetings set state = 'booked' where id = '00000000-0000-4000-8000-0000000000d1' $$,
  '23514', null, 'a booked meeting holds its settled offer and event'
);

insert into app.email_meeting_people (id, meeting_id, role, address_hash, address_ciphertext, sealed_key_id, label)
values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 'host', repeat('1', 64), 'sealed', 'k', 'Host'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d1', 'attendee', repeat('2', 64), 'sealed', 'k', 'Attendee 1'),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d2', 'attendee', repeat('2', 64), 'sealed', 'k', 'Attendee 1');

select throws_ok(
  $$ insert into app.email_meeting_people (meeting_id, role, address_hash, address_ciphertext, sealed_key_id, label)
     values ('00000000-0000-4000-8000-0000000000d1', 'copied', repeat('2', 64), 'sealed', 'k', 'Copied 1') $$,
  '23505', null, 'an address is one person of a meeting'
);

select throws_ok(
  $$ insert into app.email_meeting_people (meeting_id, role, address_hash, address_ciphertext, sealed_key_id, label)
     values ('00000000-0000-4000-8000-0000000000d1', 'host', repeat('3', 64), 'sealed', 'k', 'Host 2') $$,
  '23505', null, 'a meeting has one host'
);

select throws_ok(
  $$ insert into app.email_meeting_people (meeting_id, role, address_hash, address_ciphertext, sealed_key_id, label, present)
     values ('00000000-0000-4000-8000-0000000000d1', 'attendee', repeat('4', 64), 'sealed', 'k', 'Attendee 2', false) $$,
  '23514', null, 'an attendee stays present'
);

insert into app.email_meeting_offers (id, meeting_id, starts_at, ends_at, source, position)
values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000d1', now() + interval '2 days', now() + interval '2 days 30 minutes', 'evaluation', 1),
       ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000d2', now() + interval '2 days', now() + interval '2 days 30 minutes', 'evaluation', 1);

select throws_ok(
  $$ insert into app.email_meeting_agreements (meeting_id, offer_id, person_id, provider_message_id)
     values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e2', '<a@x>') $$,
  '23503', null, 'an agreement names an offer of its own meeting'
);

-- An agreement from a message whose receipt is later deleted.
insert into app.email_receivers (id, inbox_id, webhook_id, secret_fingerprint, operator, environment)
values ('00000000-0000-4000-8000-0000000000a1', 'inbox@example.test', 'ep_1', repeat('a', 64), 'tester', 'local');
insert into app.email_receipts (id, receiver_id, event_id, delivery_id, event_type, inbox_id, thread_id, message_id, payload_sha256, received_at)
values ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a1', 'evt_1', 'msg_1', 'message.received', 'inbox@example.test', 'thr_open', '<a@x>', repeat('c', 64), now() - interval '31 days');
insert into app.email_meeting_agreements (meeting_id, offer_id, person_id, provider_message_id)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e2', '<a@x>');

select throws_ok(
  $$ insert into app.email_meeting_agreements (meeting_id, offer_id, person_id, provider_message_id)
     values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e2', '<b@x>') $$,
  '23505', null, 'a person agrees to an offer once'
);

-- Replies: a request or a meeting, never both; fixed meeting replies need a meeting.
insert into app.requests (id, host_account_id, state, requester_name, contact_email, expires_at)
values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', 'gathering', 'Guest', 'guest@example.test', now() + interval '1 day');

select throws_ok(
  $$ insert into app.email_replies (kind, dedupe_key, request_id, email_meeting_id, inbox_id, reply_to_message_id, text, recipients_ciphertext, recipients_key_id)
     values ('stopped', 'k1', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000d1', 'inbox@example.test', '<m1@x>', 'Bye', 'sealed', 'k') $$,
  '23514', null, 'a reply names a request or a meeting, not both'
);

select throws_ok(
  $$ insert into app.email_replies (kind, dedupe_key, inbox_id, reply_to_message_id, text, recipients_ciphertext, recipients_key_id)
     values ('booked', 'k2', 'inbox@example.test', '<m1@x>', 'Booked', 'sealed', 'k') $$,
  '23514', null, 'a meeting reply names its meeting'
);

select throws_ok(
  $$ insert into app.email_replies (kind, dedupe_key, email_meeting_id, inbox_id, reply_to_message_id, text)
     values ('stopped', 'k3', '00000000-0000-4000-8000-0000000000d1', 'inbox@example.test', '<m1@x>', 'Bye') $$,
  '23514', null, 'a meeting reply freezes its recipients with its text'
);

select throws_ok(
  $$ insert into app.email_replies (kind, dedupe_key, email_meeting_id, inbox_id, reply_to_message_id, text, recipients_ciphertext, recipients_key_id)
     values ('closed', 'k4', '00000000-0000-4000-8000-0000000000d1', 'inbox@example.test', '<m1@x>', 'Closed', 'sealed', 'k') $$,
  '23514', null, 'a meeting reply is a turn or a meeting kind'
);

select lives_ok(
  $$ insert into app.email_replies (kind, dedupe_key, email_meeting_id, inbox_id, reply_to_message_id, text, recipients_ciphertext, recipients_key_id)
     values ('stopped', 'k5', '00000000-0000-4000-8000-0000000000d2', 'inbox@example.test', '<m2@x>', 'Bye', 'sealed', 'k');
     insert into app.email_replies (kind, dedupe_key, inbox_id, reply_to_message_id, text, recipients_ciphertext, recipients_key_id)
     values ('delegation_refusal', 'k6', 'inbox@example.test', '<m9@x>', 'Put Thyme in To or Cc.', 'sealed', 'k') $$,
  'a meeting reply and a refusal to a host are recorded'
);

-- The meeting conversation's discussion goes with a deleted meeting.
insert into app.discussions (id, principal_type, principal_id, audience)
values ('00000000-0000-4000-8000-0000000000aa', 'email_meeting', '00000000-0000-4000-8000-0000000000d3', 'email_meeting');

select app.cleanup_email_records(500);

select set_eq(
  $$ select thread_id from app.email_meetings $$,
  array['thr_open', 'thr_recent', 'thr_recent_event'],
  'the stopped, expired, cancelled and long-ended booked meetings are deleted; the open and recent ones stay'
);

select is_empty(
  $$ select 1 from app.email_meeting_people where meeting_id = '00000000-0000-4000-8000-0000000000d2'
     union all select 1 from app.email_meeting_offers where meeting_id = '00000000-0000-4000-8000-0000000000d2'
     union all select 1 from app.email_replies where email_meeting_id = '00000000-0000-4000-8000-0000000000d2' $$,
  'a deleted meeting takes its people, offers and replies'
);

select is_empty(
  $$ select 1 from app.discussions where id = '00000000-0000-4000-8000-0000000000aa' $$,
  'a deleted meeting takes its conversation'
);

select is(
  (select count(*)::int from app.email_meeting_agreements where meeting_id = '00000000-0000-4000-8000-0000000000d1'),
  1,
  'an agreement outlives the receipt of the message it came from'
);

select * from finish();
rollback;
