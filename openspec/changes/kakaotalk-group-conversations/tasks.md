# Tasks

This change lands in pull request #501 with `host-kakaotalk-channel` and `host-kakaotalk-mac-relay`, and waits for the same teammate approval.

## 1. Decision

- [x] 1.1 Record the user's answers (every group, every member, replies only when called) in the proposal.
- [ ] 1.2 Teammate review of D1 to D6 and Q1 to Q3.

## 2. Service

- [x] 2.1 Add `kakaotalk_groups` and `kakaotalk_group_messages`, the `kakaotalk_group` principal, the `group_chat` audience and the `group` admission scope. Generate the migration with pg-delta, reset, and extend pgTAP.
- [x] 2.2 Parse `group_message` events, route group receipts to `lib/server/kakaotalk-groups.ts`, keep context, record calls, and queue replies with no binding.
- [x] 2.3 Extend authorization, principal authority, the bearer and the model limits to the group principal; add `agent/instructions/group-chat.ts`.
- [x] 2.4 Hand group replies only to the Mac relay for rooms in `groupRooms`; cut group replies without an `/app` link.
- [x] 2.5 Unit tests for calls, the input format, settings and the session gate; integration tests for context then a call, a name inside a word, the daily limit, a code, the phone and a group the account left.

## 3. Mac relay

- [x] 3.1 Send `group_message` events with the member's name, list `groupRooms`, and allow sends to them; unit tests against the recorded rows.

## 4. Documents and checks

- [x] 4.1 Update the privacy policy, PROTOCOL.md, the provider setup and the decision log, with Korean mirrors.
- [x] 4.2 Run `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, the KakaoTalk integration tests and `npm run check`.

## 5. Device (with the user's approval)

- [x] 5.1 On the Mac mini, against local eve: a call in 카톡테스트용 is answered in the group. Done on 2026-11-26: the call was forwarded and the reply `accepted` after the landing check. Afterwards the default names became `TimeRabbit` and `타임래빗` only, at the user's request.

## 6. Calls in a burst (2026-12-11)

- [x] 6.1 Join a call to the group's input still waiting for its turn, under the discussion's lock and a per-group call lock, with the context since it; list several calls in order as `[call n]` lines (`joinGroupInput`), once each.
- [x] 6.2 Hold a new input for `KAKAOTALK_GROUP_BATCH_SECONDS` (default 5) and start its turn from the `kakaotalk_group_turn` job, queued with the input and waiting before its transaction after the rest of the worker's batch; deliver a joined input whose window is over at once.
- [x] 6.3 Record one reply per input, so a batch counts once toward the daily limits; leave fixed commands and `kakaotalk_room_call` starts unbatched; keep a batch's reply when a tool posts a fixed line for its first call; start no meeting in a batch whose first call does not ask for one.
- [x] 6.4 Tell the model in both group fragments how a batch reads and to answer each call once, in order, in one short reply.
- [x] 6.5 Unit tests for the batch input and the setting; integration tests for three rapid calls, calls while a turn runs, a call after the turn, a retried receipt, a command during a batch, the daily limit, two calls at once, a tool's fixed line in a batch and a batch whose first call does not ask; a worker test for a job that waits before its transaction.
- [ ] 6.6 On the Mac mini (with the owner's approval): a burst of calls in a test group gets one reply.
