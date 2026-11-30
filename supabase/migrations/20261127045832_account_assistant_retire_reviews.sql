-- Data change for account-assistant-session, kept apart from the generated
-- schema migration (CLAUDE.md: backfills in their own versioned migration).
-- Retire the obsolete host-review runtimes without copying their private
-- histories into any other audience. Existing generation fences deny them.
UPDATE app.agent_sessions s SET state = 'retired', updated_at = now()
FROM app.discussions d WHERE d.id = s.discussion_id
  AND d.principal_type = 'host_account' AND d.audience = 'host_review'
  AND s.state <> 'retired';

-- A queued reply from a retired review must not be delivered after cutover.
UPDATE app.imessage_outbox o SET state = 'suppressed', failure_category = 'retired_session',
  recipient_ciphertext = null, text_ciphertext = null, completed_at = now(), updated_at = now()
FROM app.conversation_inputs i JOIN app.discussions d ON d.id = i.discussion_id
WHERE o.input_id = i.id AND d.principal_type = 'host_account' AND d.audience = 'host_review'
  AND o.state IN ('waiting', 'queued');

-- imessage_bindings.selected_request_id is no longer read or written. It is
-- dropped by a later migration, after this release is live, so the previous
-- deployment keeps working while this one rolls out.
