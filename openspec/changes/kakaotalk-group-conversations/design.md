# Design

## Context

A KakaoTalk group is a room with several people and the product's account. The Mac relay ([`host-kakaotalk-mac-relay`](../host-kakaotalk-mac-relay/design.md)) reads every room's messages from KakaoTalk for Mac's database with exact room and user IDs. Every eve conversation so far belongs to a host account or to an open request, and every model call is charged to one of them (`lib/server/model-limits.ts`). A group has neither.

## Goals / Non-Goals

**Goals**

- A member who calls the assistant in any group the account is in gets an answer in that group.
- The assistant understands the call from the group's recent messages.
- A group can never reach a host's calendar, requests or settings.
- Spend per group and in total is bounded.

**Non-Goals**

- Scheduling in a group: proposing times, collecting answers, booking. The group-chat scheduling draft owns that (Q2).
- Groups on the Android relay, Telegram or iMessage.
- Answering untitled groups (Q3).

## Decisions

### 1. Which groups and messages

The Mac relay sends a `group_message` event for each text message from another member of a group or open chat:

```json
{ "relay": "mac", "kind": "group_message", "eventId": "<chatId>:log:<logId>", "roomId": "<chatId>", "roomName": "카톡테스트용", "senderUserId": "93652019", "senderName": "Dohyeon Dodo Park", "text": "…", "postedAt": "…" }
```

The account's own messages, non-text messages and messages with a link code are not sent as text; a code still goes as `void_code`. The service stores the event as a receipt with `space_type` `group`, the member's user ID as the sender and the room as the space, so receipts of one group stay in order. The relay's config can turn it off (`"groupMessages": false`).

### 2. A conversation owned by no host

`app.kakaotalk_groups` holds one row per room: the room's keyed hash, the sealed room ID and `left_at`. A group is the principal `{ type: "kakaotalk_group", id }`, with one `discussions` row of audience `group_chat`. Its eve principal ID is `group:<id>`, and the session attributes carry `groupId`. The authorization path accepts a group's bearer for its own discussion while the account is in the group, and for reading afterwards. `withPrincipalAuthority` and the model limits refuse a group the account left.

Every tool and every fragment but `base.md` is gated on a host or requester session, so a group session has no tools. Rejected: running the message in the session of a member who is a linked host. The group would then reach that host's calendar and requests through the tools, and other members' messages would sit in the host's private conversation.

### 3. Context and calls

A message calls the assistant when it names one of `KAKAOTALK_GROUP_NAMES` (default `Thyme`, `TimeRabbit` and `타임래빗`: the account's KakaoTalk name since 2026-11-30, `group-chat-scheduling` D18, and its earlier name in English and Korean, which still call it), with or without `@` in front. A Latin name counts only as a whole word, so "TimeRabbits" does not call. A Korean name counts when no Hangul syllable comes right before it and nothing or a particle (아, 야, 님, 한테, 에게, …) comes right after it, so "타임래빗아" calls and "새타임래빗" does not. An `@` before another member's name ("@김철수") calls no one. The assistant's other names are left out on purpose: "eve" is the framework the service runs on, not a name members see, and the Korean "타임" is an everyday word ("다음 타임").

A message that does not call is sealed into `app.kakaotalk_group_messages` as one line, `name: text`, and runs no model. A group keeps at most 30 such lines, and an hourly sweep removes every line past 24 hours. A call reads the kept lines, oldest first, and records one input; the same transaction that records the input deletes exactly the lines it read. A call that admission defers, or that fails before its input is recorded, therefore loses no context, and a recorded call never sends the same lines twice:

```text
[KakaoTalk group] 카톡테스트용
Earlier messages:
Kim: 다음 주에 다같이 밥 먹을까?
Lee: 좋아 화요일 어때

Message to you:
Park: 타임래빗, 화요일 저녁 괜찮을까?
```

If the input is too long, the oldest lines are left out, and deleted with the rest. The input is keyed by the receipt, so a retried job records nothing twice; it then records the reply whatever the limits say by then. An untitled group's call is kept as context, because its reply could not be sent (Q3).

### 4. Replies

The reply is a `turn` row with no host, binding or request, for the group's room, waiting on the input as host replies do. Its dedupe key starts with `group-input:`, the one marker the claim, the daily count and the reply's cut use to tell a group's reply from a host's or a guest's. When the turn ends it is frozen with the turn's text, cut at the usual length with no link to `/app`. The claim hands it out in reply mode only to the Mac relay, and only for a room in the claim's new `groupRooms` list: titled groups whose title no other room's name contains. The Mac relay sends it with the same checks as a 1:1 reply (the chat-list check and the landing check). While the phone is the active relay, the row is suppressed as `unsupported`, and a group reply still queued an hour after the call is suppressed as `stale`: a late answer out of context is worse than none.

### 5. Limits and cost

- At most `KAKAOTALK_GROUP_DAILY_REPLIES` (30) calls in one group and `KAKAOTALK_GROUPS_DAILY_REPLIES` (300) across groups are answered in 24 hours, counted from the group reply rows under one lock, so parallel receipts of different groups never pass the total together. A call past either limit is kept as context.
- Inputs pass the conversation admission windows under a new `group` scope (20 a minute, 100 an hour per group), and the service windows.
- Model calls are charged to the group's principal under the groups' own allowances: $3 per group and $20 for all groups together per 24-hour window, inside the service window. They do not draw on the anonymous pool, so groups cannot use up what unconfirmed guests depend on.

### 6. A failed session

A group has no recovery page. When its latest session has failed, the next call starts the next generation and its unfinished inputs go on there in order, so one failure never silences the group.

### 7. Retention

The hourly sweep (`app.sweep_kakaotalk_group_messages`) removes context lines past 24 hours, and deletes a group's whole conversation (its inputs, which hold the calls and the context sent with them, its sessions and recorded events) 30 days after the group's last call, through `app.delete_discussion_records`. Receipts follow the 30-day rule of the KakaoTalk records. A group's row holds only the room's hash and sealed ID.

### 8. Instructions

`agent/instructions/group-chat.ts` applies to `group_chat` sessions only. It says the assistant is in a group, reads the input's format, answers the calling message in its language in a few plain sentences, has no tools, never claims to have checked a calendar or booked anything, and points people to findmeatime.com or a 1:1 chat with the account to set up a meeting.

### 9. Calls in a burst (2026-12-11)

On 2026-12-11 members of one group called the account nine times in about three minutes. Each call became its own input and its own reply, so the room would have got nine answers in a row, and when the relay failed they were lost one by one. The owner asked for calls in one room to be handled as a queue, in order, and answered together.

- **Joining.** A call that comes while the group's last input still waits for its turn, never delivered, joins that input instead of starting its own. It is joined under the discussion's row lock, which delivery takes too, so the call is either in the input when its turn starts or finds it delivered (or sent) and starts an input of its own. Two calls of one group are joined or recorded one at a time: the receipt's transaction takes a per-group advisory lock (`app.kakaotalk_group_calls:<room hash>`) first, before the room's fixed commands (which may take the global reply-limit lock), so the order is always this lock and then that one; a room call's job takes it before it looks for an input to join. So a receipt and a room call's job processed at once cannot both miss each other's input and start two. The input itself is joined or recorded on its own connection, which never takes that lock, so no lock cycle passes through the application. The context written since the input was recorded goes with the call and is removed in the same transaction, as a new input's is.
- **The window.** A new input waits `KAKAOTALK_GROUP_BATCH_SECONDS` (default 5, at most 30, 0 for none) after its first call before its turn starts, so a member's quick follow-up and two members calling at once share it. Five seconds adds little to a reply that takes the model and the relay ten seconds or more; a longer window would delay every lone call for the sake of rare bursts. The transaction that records the input queues `kakaotalk_group_turn` with it, so no input is left accepted with no job, and the worker is woken for it at once. Before the job's transaction, holding no connection, the job waits out what is left of the window (a `prepare` step of its handler), and then starts the turn in the transaction. The worker claims up to four such jobs on their own and runs them after the rest of its batch, side by side, so the wait delays no other job, such as a room's choice or a notice. It waits in the worker rather than with a later `run_after`, because a job that is not yet due runs only at the next wake-up, which can be the minute sweep. The window is counted from the first call and does not slide, so a burst cannot hold its own answer back. An input already delivered is left alone.
- **Behind a running turn.** A call while a turn runs starts the next input, and the calls after it join that input, whatever the window; when the running turn ends, the queued input is delivered with all of them. So the nine calls of 2026-12-11 would get a reply for the first and one for everything said while it ran, and so on, rather than nine.
- **The input.** A single call reads as before (design 3). An input with several calls lists them in order under `Messages to you (n), in order:`, on a line of its own. Each call is a line that starts with `[call n]`, and the members' messages written between them are indented. A member's line starts with its sender's name, and the header with the room's title, neither of which holds a line break or leading space, so no name or text can write the heading, a call line or an indented line; the reply's send job (a batch keeps its reply) and the room meeting tools recognise a batch by the heading line alone:

  ```text
  [KakaoTalk group] 카톡테스트용
  Earlier messages:
  Kim: 이번 주말에 다같이 볼까?

  Messages to you (3), in order:
  [call 1] Lee: 타임래빗, 토요일 점심 어때?
  [call 2] Park: @Thyme 일요일은 안 돼?
    Kim: 난 토요일이 좋아
  [call 3] Choi: Thyme 몇 시간 정도 잡을까?
  ```

  The same call right after the last one, from a retried receipt or a member who sent it twice, is listed once. A call that would make the input too long drops the oldest context it brings, and with none left starts an input of its own.
- **Replies and limits.** The batch has one reply row, recorded with its first call; a call that joins records none. The daily limits count reply rows, so a batch counts once, and a call that joins adds no reply and is not counted or refused by them or by admission. A call after the batch's turn ended starts a new input and counts as usual.
- **Commands and meeting starts.** The room's fixed commands run before any of this and stay immediate. A call that starts a room meeting before the model (`kakaotalk_room_call`, `group-chat-scheduling` design 13) is not batched: each such call keeps its own job. One the job hands to the conversation joins a waiting input like any call, its facts released, and it is not counted, since its job's outcome is `forwarded` and it records no reply row. In a batch the room meeting tools act only for the first call, the input's own receipt, whose facts are the only ones kept; a later call that asks for a meeting is answered in the reply. When the first call does not ask for a meeting, `start_group_meeting` starts nothing and posts nothing in a batch, not even the hint it posts for a lone call, and tells the model to answer the others and say that whoever wants the meeting can call again, so the model cannot start a meeting from a later call's words. A fixed line a tool posts replaces the reply only for an input with one call; a batch's reply still goes, answering the other calls, and the instructions tell the model to add nothing about a meeting a fixed line covered.
- **Instructions.** Both fragments of `agent/instructions/group-chat.ts` say how a batch reads, that only a `[call n]` line is a message to the account, and ask for one short reply that answers each call in order, once, without repeating itself.

Rejected: a sliding debounce that restarts with each call, which a busy room could hold off indefinitely; a later `run_after` for the window, which waits for the minute sweep; and merging replies at send time, which would still run a turn per call.

A retried receipt whose batch was delivered meanwhile cannot find what it joined, and starts an input of its own: the call is answered twice. The receipt's transaction does nothing after the join but record its outcome, so this needs a failure in that moment.

## Risks / Trade-offs

- **Privacy.** Every member's text in every group with the account reaches the service; calls with up to 30 earlier lines reach the model. Members never agreed to Find Me a Time's terms. Mitigation: uncalled messages are kept for 24 hours at most, sealed, and a group's conversation is deleted 30 days after its last call (design 7); the privacy policy says so (Q1).
- **Abuse.** Anyone can add the account to a group and call it. The per-group and total reply limits and the groups' own model allowances bound the cost.
- **Prompt injection.** Members can write instructions to the model. The group session has no tools, so the most it can do is write text into that group.
- **Latency.** A lone call waits up to `KAKAOTALK_GROUP_BATCH_SECONDS` longer for its reply (design 9). The wait holds no database connection and runs after the rest of the worker's batch, so no other job waits with it; a worker invocation that runs turn jobs lasts that much longer.
- **Wrong group.** As for 1:1 chats, a reply goes only to a room the name rule picks, and the landing check reports any other room as `wrong_room`.

## Open Questions

- Q1 to Q3 in the [proposal](proposal.md#unresolved-decisions-for-the-team).
- Should `stop` or leaving the group (feed messages) mark the group left automatically? Today only `markGroupLeft` does, which nothing calls yet.
