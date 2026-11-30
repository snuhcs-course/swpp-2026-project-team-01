-- SMS channel schema (sms-channel design 4, 8, 9 and 11, D15): the iMessage
-- tables name SMS as a fifth channel for hosts and guests; an SMS link attempt
-- carries the consent version and time and no other channel does; SMS rows are
-- plain text, a settings preview included, and only an accepted or uncertain
-- SMS row records a delivery report; the consent and gateway tables are closed
-- to the Data API roles; a consent record closes whenever its binding ends; the
-- cleanup keeps an ended consent row for four years and then deletes it.
-- Everything runs in a rolled-back transaction.
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

select is_empty(
  $$
    select r.rolname || ' on ' || t.name
    from unnest(array['sms_consents', 'sms_gateway_health']) as t(name)
    cross join pg_roles r
    where r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, ('app.' || t.name)::regclass, 'select, insert, update, delete, truncate, references, trigger')
  $$,
  'anon and authenticated hold no privilege on the SMS tables'
);

select is_empty(
  $$
    select t.name
    from unnest(array['sms_consents', 'sms_gateway_health']) as t(name)
    join pg_class c on c.oid = ('app.' || t.name)::regclass
    where not c.relrowsecurity
  $$,
  'every SMS table enables row-level security'
);

insert into app.host_accounts (id) values
  ('00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-0000000000e2');

insert into app.requests (id, host_account_id, requester_name, contact_email, expires_at)
values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e2', 'Grace', 'grace@example.test',
        now() + interval '7 days');

-- Link attempts and consent.

select throws_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, code_hash, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000e1', 'code', repeat('a', 64), now() + interval '10 minutes') $$,
  '23514', null, 'an SMS attempt without consent is refused'
);

select throws_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, code_hash, sms_consent_version, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000e1', 'code', repeat('a', 64), '2026-11-26', now() + interval '10 minutes') $$,
  '23514', null, 'an SMS attempt needs the consent time as well as the version'
);

select throws_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, code_hash, sms_consent_at, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000e1', 'code', repeat('a', 64), now(), now() + interval '10 minutes') $$,
  '23514', null, 'an SMS attempt needs the consent version as well as the time'
);

select lives_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, code_hash, sms_consent_version, sms_consent_at, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000e1', 'code', repeat('a', 64), '2026-11-26', now(), now() + interval '10 minutes') $$,
  'a host may start an SMS attempt that carries the consent version and time'
);

select throws_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, code_hash, sms_consent_version, sms_consent_at, expires_at)
     values ('telegram', '00000000-0000-4000-8000-0000000000e2', 'code', repeat('b', 64), '2026-11-26', now(), now() + interval '10 minutes') $$,
  '23514', null, 'only an SMS attempt carries SMS consent'
);

select throws_ok(
  $$ insert into app.imessage_links (channel, host_account_id, method, phone_hash, sms_consent_version, sms_consent_at, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000e2', 'fallback', repeat('b', 64), '2026-11-26', now(), now() + interval '10 minutes') $$,
  '23514', null, 'an SMS attempt is a code attempt'
);

select lives_ok(
  $$ insert into app.imessage_links (channel, request_id, method, code_hash, sms_consent_version, sms_consent_at, expires_at)
     values ('sms', '00000000-0000-4000-8000-0000000000f1', 'code', repeat('c', 64), '2026-11-26', now(), now() + interval '15 minutes') $$,
  'a guest may start an SMS attempt with consent'
);

-- Bindings and receipts.

select lives_ok(
  $$ insert into app.imessage_bindings (channel, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
     values ('sms', '00000000-0000-4000-8000-0000000000e1', repeat('d', 64), 'sealed', 'k') $$,
  'a host may bind an SMS sender'
);

select throws_ok(
  $$ insert into app.imessage_bindings (channel, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
     values ('imessage', '00000000-0000-4000-8000-0000000000e1', repeat('e', 64), 'sealed', 'k') $$,
  '23505', null, 'a host has one active binding across the five channels'
);

select lives_ok(
  $$ insert into app.requester_imessage_bindings (request_id, channel, sender_hash, sender_ciphertext, sealed_key_id)
     values ('00000000-0000-4000-8000-0000000000f1', 'sms', repeat('d', 64), 'sealed', 'k') $$,
  'a guest may bind the same SMS sender to a request'
);

select lives_ok(
  $$ insert into app.imessage_receipts (channel, message_id, webhook_id, sender_hash, space_hash, space_type, content_type, payload_sha256)
     values ('sms', 'sms:As5XGheWcuW9N8KN9ApBd', 'sms-gate', repeat('d', 64), repeat('d', 64), 'dm', 'text', repeat('f', 64)) $$,
  'an SMS receipt is stored'
);

-- Outbox.

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id)
     values ('sms', 'schedule_image', 'sms1', repeat('d', 64), 't', 'k') $$,
  '23514', null, 'no picture goes out on SMS'
);

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id)
     values ('sms', 'signal', 'sms1b', repeat('d', 64), 't', 'k') $$,
  '23514', null, 'no read mark, typing bubble or tapback goes out on SMS'
);

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id)
     values ('sms', 'contact_card', 'sms1c', repeat('d', 64), 't', 'k') $$,
  '23514', null, 'no contact card goes out on SMS'
);

select lives_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id, review_hash)
     values ('sms', 'image', 'sms1d', repeat('d', 64), 't', 'k', repeat('9', 64)) $$,
  'a settings preview row keeps its review hash on SMS'
);

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id, buttons)
     values ('sms', 'notice', 'sms2', repeat('d', 64), 't', 'k', '{"kind": "settings", "ref": "x"}') $$,
  '23514', null, 'no buttons go out on SMS'
);

select lives_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, sealed_key_id, state, dispatched_at, completed_at,
                                      provider_message_id, delivered_at)
     values ('sms', 'notice', 'sms3', repeat('d', 64), 'k', 'accepted', now(), now(), 'row-id', now()) $$,
  'an accepted SMS row records a delivery report'
);

select lives_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, sealed_key_id, state, dispatched_at, completed_at, delivery_failure)
     values ('sms', 'notice', 'sms3b', repeat('d', 64), 'k', 'uncertain', now(), now(), 'RESULT_ERROR_GENERIC_FAILURE') $$,
  'an uncertain SMS row records a failure report'
);

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, text_ciphertext, sealed_key_id, delivery_failure)
     values ('sms', 'notice', 'sms4', repeat('d', 64), 't', 'k', 'RESULT_ERROR_GENERIC_FAILURE') $$,
  '23514', null, 'a queued SMS row has no delivery report'
);

select throws_ok(
  $$ insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, sealed_key_id, state, dispatched_at, completed_at, delivered_at)
     values ('whatsapp', 'notice', 'sms5', repeat('d', 64), 'k', 'accepted', now(), now(), now()) $$,
  '23514', null, 'only an SMS row records a gateway delivery report'
);

-- Gateway health.

select throws_ok(
  $$ insert into app.sms_gateway_health (gateway, device_id) values ('second', 'other') $$,
  '23514', null, 'there is one gateway row'
);

-- Consent records close with their bindings.

insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
select repeat('d', 64), 'host', id, '2026-11-26', now() from app.imessage_bindings where channel = 'sms';
insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
select repeat('d', 64), 'guest', id, '2026-11-26', now() from app.requester_imessage_bindings where channel = 'sms';

update app.requester_imessage_bindings set state = 'ended', ended_at = now(), sender_ciphertext = null where channel = 'sms';

select is(
  (select ended_reason from app.sms_consents where role = 'guest'),
  'ended',
  'a guest binding that ends closes its consent record'
);

update app.sms_consents set ended_at = now(), ended_reason = 'opted_out' where role = 'host';
update app.imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null where channel = 'sms';

select is(
  (select ended_reason from app.sms_consents where role = 'host'),
  'opted_out',
  'a reason written before the binding ends is kept'
);

insert into app.imessage_bindings (id, channel, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
values ('00000000-0000-4000-8000-0000000000d1', 'sms', '00000000-0000-4000-8000-0000000000e1', repeat('5', 64), 'sealed', 'k');
insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
values (repeat('5', 64), 'host', '00000000-0000-4000-8000-0000000000d1', '2026-11-26', now());
update app.imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null
where id = '00000000-0000-4000-8000-0000000000d1';

select is(
  (select ended_reason from app.sms_consents where binding_id = '00000000-0000-4000-8000-0000000000d1'),
  'unlinked',
  'an unlinked host binding closes its consent record as unlinked'
);

insert into app.imessage_bindings (id, channel, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
values ('00000000-0000-4000-8000-0000000000d2', 'sms', '00000000-0000-4000-8000-0000000000e2', repeat('6', 64), 'sealed', 'k');
insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
values (repeat('6', 64), 'host', '00000000-0000-4000-8000-0000000000d2', '2026-11-26', now());
delete from app.host_accounts where id = '00000000-0000-4000-8000-0000000000e2';

select is(
  (select array[ended_reason, (ended_at is not null)::text] from app.sms_consents where binding_id = '00000000-0000-4000-8000-0000000000d2'),
  array['ended', 'true'],
  'deleting the account closes its SMS consent record and keeps it'
);

-- Consent records and their retention.

insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at, created_at, ended_at, ended_reason)
values
  (repeat('1', 64), 'host', gen_random_uuid(), '2026-11-26', now() - interval '40 days', now() - interval '40 days',
   now() - interval '31 days', 'unlinked'),
  (repeat('2', 64), 'guest', gen_random_uuid(), '2026-11-26', now() - interval '5 years', now() - interval '5 years',
   now() - interval '4 years 1 day', 'opted_out'),
  (repeat('7', 64), 'host', gen_random_uuid(), '2026-11-26', now() - interval '5 years', now() - interval '5 years',
   now() - interval '4 years' + interval '1 day', 'unlinked'),
  (repeat('3', 64), 'host', gen_random_uuid(), '2026-11-26', now() - interval '5 years', now() - interval '5 years', null, null);

select throws_ok(
  $$ insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at, ended_at)
     values (repeat('4', 64), 'host', gen_random_uuid(), '2026-11-26', now(), now()) $$,
  '23514', null, 'an ended consent says why it ended'
);

select app.cleanup_imessage_records(500);

select is(
  (select array_agg(sender_hash order by sender_hash) from app.sms_consents
   where sender_hash in (repeat('1', 64), repeat('2', 64), repeat('3', 64), repeat('7', 64))),
  array[repeat('1', 64), repeat('3', 64), repeat('7', 64)],
  'cleanup keeps consents that ended 31 days or a day short of four years ago and an open one, and deletes one ended over four years ago'
);

select is(
  (select array_agg(c ->> 'name') from jsonb_array_elements(app.operator_channel_usage_report('week', 1, '2000-01-14') -> 'channels') c),
  array['imessage', 'whatsapp', 'telegram', 'kakaotalk', 'sms'],
  'the channel usage report lists SMS last'
);

select * from finish();

rollback;
