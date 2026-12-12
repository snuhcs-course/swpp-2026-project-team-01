# Telemetry map

What the product measures, journey by journey and boundary by boundary: the signal, where the code emits it, which outcomes it tells apart, where to read it and what checks it. It covers the three kinds of telemetry the app has:

- **Product analytics (PostHog).** Events from the browser, the server, the job worker, the channel receivers, the outboxes and the agent's hook. Their names and properties are fixed in [`lib/contracts/analytics-events.ts`](../../lib/contracts/analytics-events.ts); the server and the browser drop anything that file does not name, and a property value is a number, a boolean, `null` or an identifier-like token, so no message, name, address, title or error text is sent. Setup and project settings are in [Provider setup → PostHog](03_provider_setup.md#posthog).
- **Operational records (database).** Counts and health that the database keeps itself: `app.channel_usage_days` (hourly cron `app-channel-usage`), the KakaoTalk relay's heartbeats (`app-kakaotalk-relay`, every minute) and the diagnostics categories. Read them with `npm run admin -- diagnostics ...` ([Daily diagnostics](03_provider_setup.md#daily-diagnostics)).

- **Operator alerts (Slack).** Lines posted to the team's Slack channel from the production deployment ([#702](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/702), [`lib/server/ops-alerts.ts`](../../lib/server/ops-alerts.ts), setup in [Slack alerts](03_provider_setup.md#slack-alerts)): a confirmed or changed 1:1 booking and a booked group meeting; unhandled server errors (Next.js `onRequestError`), exhausted jobs and unrecorded job outcomes, throttled; and, by outbox row ID, a KakaoTalk message moved to the long retry, a failing chat, a message given up after retrying, a wrong-room report and the relay going down ([`host-kakaotalk-mac-relay` design 10](../../openspec/changes/host-kakaotalk-mac-relay/design.md#10-recovering-messages-the-relay-could-not-start-2026-12-11)). The relay-down and SQL give-up lines go through an `ops_alert` job that `app.check_kakaotalk_relay` publishes. No name, address, room, message text, request path or error message is posted; a failed post is logged as `ops_alert_failed` or `ops_alert_rejected`.

Where the two overlap, the database is the reference: a PostHog count that disagrees with it points to a lost or duplicated event.

## Rules every event follows

| Rule | Where it is enforced |
|---|---|
| Sent only from the Vercel production deployment with `POSTHOG_PROJECT_KEY` set; never from a preview, locally or in CI, where tests replace the client | [`lib/server/analytics-gate.ts`](../../lib/server/analytics-gate.ts), mirrored by `apps/web/next.config.ts` and checked against it in `apps/web/lib/analytics.test.ts` |
| An event about stored state is sent once its transaction commits; a rollback sends nothing | `afterCommit` in [`lib/server/database.ts`](../../lib/server/database.ts), `captureAfterCommit` in [`lib/server/product-analytics.ts`](../../lib/server/product-analytics.ts); `tests/integration/after-commit.test.ts` |
| Only contract names and properties; values are tokens | [`lib/contracts/analytics-events.ts`](../../lib/contracts/analytics-events.ts); server `analyticsMessage`, browser `analyticsEvent` |
| A failed send never changes the caller; it is logged as `product_analytics_send_failed` with the error class only | `logAnalyticsFailure` in `lib/server/product-analytics.ts` |
| A host is identified by their host account ID; anyone else by a hash of a journey-scoped ID (`request`, `guest`, `group_meeting`, `agent`) with no person profile | `analyticsMessage` |
| Browser: addresses redacted, exception text removed, console lines never recorded, replay masks all text and inputs | [`apps/web/lib/analytics.ts`](../../apps/web/lib/analytics.ts), [`apps/web/app/_components/analytics.tsx`](../../apps/web/app/_components/analytics.tsx) |

A browser call to action (`cta_clicked`) records intent only; the matching completion is always a server event recorded from stored state. For example, `cta_clicked` with `guest_submit_availability` is the click, and `group.room_paint` with outcome `created` is the saved answer.

## Host journey

| Step | Signal (outcomes) | Emitted in | Read |
|---|---|---|---|
| Landing and sign-in | `$pageview`; `cta_clicked` `host_sign_in`; `host_signed_in` (`signed_up`, `signed_in`, `suspended`, `limited`, `failed`) | browser; [`google-sign-in.ts`](../../lib/server/google-sign-in.ts) | PostHog |
| Calendar connection | `cta_clicked` `host_connect_calendar`; `calendar_connected` `party: host` (`granted`); `calendar_disconnected` `party: host` | `google-sign-in.ts`, [`host-calendar-disconnect.ts`](../../lib/server/host-calendar-disconnect.ts) | PostHog; person property `calendar_connected` |
| Setup | each command by its operation (`setup.update_draft`, `setup.confirm_settings`, ...) or `command_failed` (`category`, `reason`); `cta_clicked` `host_confirm_settings`; `image_analyzed` `host_schedule_image` (`read`, `unclear`, `limited`, `unavailable`, `refused`); `job_processed` kind `calendar_analysis` | [`commands.ts`](../../lib/server/commands.ts), [`host-schedule-image.ts`](../../lib/server/host-schedule-image.ts), [`job-worker.ts`](../../lib/server/job-worker.ts) | PostHog |
| Messenger link | `cta_clicked` `host_link_messenger`; `imessage.link.create`, `imessage.link.send_code`, `imessage.link.verify_code`; `channel_message_received` with `link_code` shape | `commands.ts`, [`photon-receiver.ts`](../../lib/server/photon-receiver.ts) | PostHog; `diagnostics usage` (active hosts per channel), `diagnostics unlinked-texts` |
| Conversation with the assistant | `agent_session_started`, `agent_turn_completed`, `agent_turn_failed` (`code`, `terminal`), `agent_tool_called` (`tool`, `is_error`) with `audience` `host_setup` or `host_review` | [`agent/hooks/analytics.ts`](../../agent/hooks/analytics.ts) | PostHog; `diagnostics snapshot` (`sessions_failed`, `inputs_unanswered`) |
| Deciding requests | the decision commands (`request.host_evaluate`, `account.decide_request`, ...) | `commands.ts` | PostHog |

## Requester and guest journey

| Step | Signal (outcomes) | Emitted in | Read |
|---|---|---|---|
| Starting and identifying | `request.start`, `request.identify`, `request.identify_account`; `cta_clicked` `guest_identify` | `commands.ts`; browser | PostHog |
| Calendar | `cta_clicked` `guest_connect_calendar`; `calendar_connected` `party: requester` (`identified`, `connected`, `joined`, `refused`, `cancelled`, `failed`); `image_analyzed` `guest_screenshot`; `calendar.select`, `calendar.disconnect` | [`requester-google.ts`](../../lib/server/requester-google.ts), [`calendar-screenshot.ts`](../../lib/server/calendar-screenshot.ts), `commands.ts` | PostHog |
| Answering a group meeting | `cta_clicked` `guest_submit_availability`; `group.room_paint` (`created`, `changed`) or `command_failed` with its `reason`; `request.group.room_answer` | [`group-room-answers.ts`](../../lib/server/group-room-answers.ts), `commands.ts` | PostHog |
| Agreeing and booking | the agreement commands; `job_processed` kind `booking` (`result`: `completed`, `duplicate`, `fenced`, `deferred`, `failed`, `exhausted`) | `commands.ts`, `job-worker.ts` | PostHog; `diagnostics usage` (bookings per channel), `diagnostics snapshot` (`bookings_uncertain`, `bookings_reserved_stale`) |
| Changing, cancelling, withdrawing | `cta_clicked` `guest_change_meeting`, `guest_cancel_meeting`, `guest_withdraw_request`; `booking.change`, `booking.cancel`, `request.change_agreement`, `request.withdraw` | browser; `commands.ts` | PostHog |
| Lost booking link | `booking_link_resent` (`accepted`, `repeated`, `limited`); `job_processed` kind `link_resend`; `message_send` `channel: email` kind `link_resend` | [`link-resend.ts`](../../lib/server/link-resend.ts) | PostHog |

## KakaoTalk group meetings

| Signal (outcomes) | Emitted in | Read |
|---|---|---|
| `room_claim_confirmed` (`claimed`, `mine`, `closed`, `refused`) | [`kakaotalk-room-meetings.ts`](../../lib/server/kakaotalk-room-meetings.ts) | PostHog |
| The group chat's tools as `agent_tool_called` | `agent/hooks/analytics.ts` | PostHog |
| `job_processed` kinds `kakaotalk_room_call`, `kakaotalk_room_ready`, `kakaotalk_room_progress`, `kakaotalk_room_choice`, `kakaotalk_room_lapse`, `kakaotalk_room_hostless_end`, `kakaotalk_room_options_repost` | `job-worker.ts` | PostHog |
| `message_send` `channel: kakaotalk` (see Outbound) | [`kakaotalk-outbox.ts`](../../lib/server/kakaotalk-outbox.ts) | PostHog |
| Relay health: `kakaotalk_relay_heartbeats` (`down_since`, `down_cause`, `down_alerts`); diagnostics `kakaotalk_relay_down`, `kakaotalk_wrong_room`, `kakaotalk_retrying`, `kakaotalk_chat_failing` | database (`app-kakaotalk-relay` cron; outbox rows) | `diagnostics snapshot` |

## Channels

| Boundary | Signal (outcomes) | Emitted in | Read |
|---|---|---|---|
| Inbound iMessage, WhatsApp, SMS, KakaoTalk | `channel_message_received` (`channel`, `content_type`, `space_type`, `link_code`), after the receipt commits | `storeReceipt` in `photon-receiver.ts`, shared by every messenger receiver | PostHog; `diagnostics usage` (`inbound_messages` is the reference count) |
| Inbound email | `channel_message_received` `channel: email`, after the receipt is stored | [`agentmail-receiver.ts`](../../lib/server/agentmail-receiver.ts) | PostHog |
| Outbound messenger messages | `message_send` with `channel`, `kind`, `category` and `stage`: `queued` (or `suppressed`) when recorded, then once `accepted`, `failed`, `uncertain` or `suppressed`; SMS adds `delivered` or `delivery_failed` from the gateway's first report | [`outbox-analytics.ts`](../../lib/server/outbox-analytics.ts), called wherever `app.imessage_outbox` is inserted or reaches a final state | PostHog; `app.imessage_outbox` states; diagnostics `imessage_uncertain` |
| Outbound email (transactional and thread replies) | `message_send` `channel: email`, `kind` the email's kind or `reply_<kind>`, stages `queued`, `accepted`, `rejected`, `uncertain`, `suppressed` | [`email-delivery.ts`](../../lib/server/email-delivery.ts), [`email-replies.ts`](../../lib/server/email-replies.ts) | PostHog; diagnostics `email_deliveries_uncertain`, `email_replies_uncertain` |

`message_send` counts each message once, whatever its retries: `queued` once per row, one final stage per row. Retries show as `job_processed` with the same `kind` and a higher `attempt`. So sent messages are `message_send` `stage: accepted`, and attempts are `job_processed` events.

## Agents, OAuth and MCP

| Signal (outcomes) | Emitted in | Read |
|---|---|---|
| `agent_authorization` `step: register` (`registered`, `refused`), `authorize` (`started`, with `role`), `decision` (`allowed`, `denied`, `sign_in`, `problem`, `unavailable`), `token_code` and `token_refresh` (`issued` or the OAuth error code), `revoke` (`answered`) | [`agent-oauth-routes.ts`](../../lib/server/agent-oauth-routes.ts), [`agent-authorize.ts`](../../lib/server/agent-authorize.ts) | PostHog |
| MCP tool calls that change state, as their command's event | [`agent-tools.ts`](../../lib/server/agent-tools.ts) through `commands.ts` | PostHog |

## Job queue

`job_processed` (`kind`, `result`, `attempt`) for every job the worker runs; every kind in `JOB_HANDLERS` ([`job-handlers.ts`](../../lib/server/job-handlers.ts)) goes through `runWorkerBatch`. Backlog and failure are the database's to report: diagnostics `jobs_overdue`, `jobs_exhausted` and `jobs_lease_expired`.

## Not measured

- MCP calls that only read (`[handle]/mcp`, `mcp`): no event.
- A guest linking their own messenger number: the server's link commands only, no browser call to action.
- The `signal` marker row `host-sent-requests.ts` records for a replay is not a message and reports no `message_send`.
- Hooks are at least once: a re-run eve step sends its `agent_*` events again (eve's hooks guide, "Persist events to your own database").

## How it is verified

- **In CI (unit).** `lib/contracts/analytics-events.test.ts` (the contract refuses free text and unnamed events), `lib/server/product-analytics.test.ts` (gate, contract filtering, failure logging, waiting for the send), `apps/web/lib/analytics.test.ts` (the web gate, the server gate and `next.config.ts` agree for every combination of Vercel's variables; exception text removed; calls to action), `apps/web/app/_components/analytics.test.ts` (SDK options), `apps/web/app/_components/cta-markup.test.tsx` (marked buttons), `agent/hooks/analytics.test.ts` (the hook returns the send and sends no tool input or output).
- **In CI (integration).** `tests/integration/after-commit.test.ts` (commit, rollback, failing task), `tests/integration/group-chat-room-flow.test.ts` (room paint events carry no name, token or title).
- **On production.** There is no preview to test on (the Vercel project has no Git connection), so run each journey above on `findmeatime.com` with a test host account, filter PostHog by that host's person (a guest's events carry the request's or meeting's pseudonym), and compare PostHog's events with the database's records for the same period: `message_send` `accepted` with the outbox states, `channel_message_received` with `diagnostics usage`, `job_processed` failures with `diagnostics snapshot`.
