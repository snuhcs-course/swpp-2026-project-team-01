# Tasks

This change lands in pull request #501 together with [`host-kakaotalk-channel`](../host-kakaotalk-channel/tasks.md), and its release waits for the same teammate approval (Q1).

## 1. Decision

- [x] 1.1 Check on the Mac mini that `kakaocli` reads the database and sends to a 1:1 chat, and that the Mac `chatId` equals the phone's room ID. Recorded in the [proposal](proposal.md#why).
- [x] 1.2 Update `host-kakaotalk-channel`'s design (rejected options), its D1 row and the [decision log](../../../documentations/technical_specification/08_decision_log.md), and regenerate the Korean mirror.
- [ ] 1.3 Teammate review of D1 to D8 and Q1 to Q3 in the pull request.

## 2. Service

- [x] 2.1 Add `leave_room` to the outbox kind check (KakaoTalk only) and `relay_kind` to the heartbeat row. Generate the migration with pg-delta, verify `supabase db reset --local`, and extend the pgTAP test.
- [x] 2.2 Add `KAKAOTALK_ACTIVE_RELAY`, the `relay` body field and the standby `409` to the webhook, claim and heartbeat routes ([design 1](design.md#1-relays-and-the-active-one)). Accept the log-form event ID, `senderUserId` and `room_members` from the Mac relay ([design 4](design.md#4-events)).
- [x] 2.3 In the claim: no nudge and nothing while locked for the Mac relay, the `leave` mode with `memberRooms` ([design 7](design.md#7-leaving-a-room)), and `queueKakaoTalkLeave`. In the result: the `wrong_room` reason and its alert ([design 5](design.md#5-sending-and-wrong-room-safety)).
- [x] 2.4 Integration tests: standby refusals, a switch of relays, a Mac link and reply, a wrong-room report, leave and its suppressions.

## 3. Mac relay daemon

- [x] 3.1 Scaffold `apps/kakaotalk-mac-relay/` (TypeScript on Node 24): the signer with PROTOCOL.md's known-answer vectors, the database reader with the display-member decoder, and the room rules ([design 3](design.md#3-reading-the-database), [design 5](design.md#5-sending-and-wrong-room-safety), [design 6](design.md#6-no-first-11-message)). Unit tests run against database rows recorded on the Mac mini, with IDs and names replaced.
- [x] 3.2 Add the watcher with its saved per-room marks, the event builder, the webhook queue, the claim loop, the send flow with its three checks, the leave flow and the heartbeat. Unit tests use chat-list fixtures in `kakaocli`'s structure and a fake `kakaocli`; a recorded chat list waits for task 5.3.
- [x] 3.3 Add the Swift helper `kakao-ax` (`supervise`, `probe`, `rows`, `leave`), the LaunchAgent template and the README with setup, grants and the `kakaocli` patch.
- [x] 3.4 Integration test: the daemon's loop against the local routes with the stand-in database, from a code message to the welcome and the reply to the host's turn, each accepted in the right room.

## 4. Documents and checks

- [x] 4.1 Add the Mac relay section to `apps/kakaotalk-relay/PROTOCOL.md` and to the provider setup, with the Korean mirror.
- [x] 4.2 Run `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, the KakaoTalk integration tests and `npm run check`.

## 5. Device (with the user's approval)

- [ ] 5.1 Install the daemon and helper on the Mac mini, grant Accessibility to the helper, and turn off the grant for `sshd-keygen-wrapper`. Partly done on 2026-11-29: the daemon and helper run under the LaunchAgent from the Application Support folder with Accessibility and Full Disk Access on the helper; the `sshd-keygen-wrapper` grants are still on.
- [x] 5.2 End to end on the mini against a local service: an incoming 1:1 message gets an eve reply in the same room. Done on 2026-11-26: the code linked the chat, the welcome and eve's reply were both `accepted` after the landing check, and a message in the group stored nothing.
- [ ] 5.3 With the screen unlocked, record `kakao-ax rows` and the chat window's menu as fixtures, and leave one test group.
- [ ] 5.4 Offer the `kakaocli` fixes upstream (Q3).

## 6. Recovering messages the relay could not start (2026-12-11)

- [x] 6.1 Keep a row reported only `not_started` for the long retry (10 minutes, 30 minutes, then hourly, up to 24 hours), end it as `retry_expired` or `stale` by [design 10](design.md#10-recovering-messages-the-relay-could-not-start-2026-12-11)'s rules, and keep nudges at three requeues.
- [x] 6.2 Hold a chat behind its retrying row, end a row whose end is due without waiting out its delay, and try the chats' heads least recently served first.
- [x] 6.3 Add `kakaotalk_retrying` and `kakaotalk_chat_failing` to the operator snapshot and end expired retries in `app.check_kakaotalk_relay` (migration `kakaotalk_outbox_recovery`) and log the long retry and a failing chat once each, by row ID.
- [x] 6.4 Unit tests for the delays and the retry rule; integration tests for the long retry, its ends, a row that waited behind a retried one, room meeting lines, the chats' turns and the alerts; the diagnostics test's category list.
- [x] 6.5 Update PROTOCOL.md and the provider setup's operator section.
- [ ] 6.6 After the deploy, watch `kakaotalk_retrying` and `kakaotalk_chat_failing` in the snapshot for a week and check the delays against what the Mac relay's not_started reports show.

## 7. 1:1 rooms reached by their exact label (#709)

- [x] 7.1 List in the claim's `labeledRooms`, while the helper can read a chat window, each 1:1 room the name rule cannot address whose name is no other room's chat-list label, and post to it only through the helper's one row under that exact label (design 5).
- [x] 7.2 Hand such a room's rows out on the service as for `replyableRooms`.
- [x] 7.3 Unit tests for the room rule and the delivery; an integration test for a host whose name an untitled group's label lists; PROTOCOL.md.
- [ ] 7.4 Install the relay on the Mac mini and watch the host's queued link confirmation go out.
