# Design

## Context

What exists today:

- **Receiving.** `POST /photon/webhook` verifies the signature and stores every inbound iMessage `messages` event as a receipt, group ones included. `inboundMessage` in `lib/server/photon-receiver.ts` reads `space.type` (`dm` or `group`), and the sender and space are kept as keyed hashes plus sealed copies.
- **Dropping.** In `lib/server/imessage-receipts.ts`, a link code from a group voids its attempt. Every other group receipt is `ignored`. The group branch, which calls `handleRoomMessage` and then `receiveGroupMessage`, runs only for `channel === "kakaotalk" && spaceType === "group"`.
- **Who reaches the project.** On Photon's shared lines only registered users' messages reach the project, and each registered user is given a number from a shared pool (`lib/server/photon.ts`, the registration comment; `imessage-number-registration`). A group therefore has no single line address: the line in a group is the pool number of whoever added it, and the messages of members who never registered may never reach the webhook. Task 1.2 settles both before anything else is built.
- **Sending.** The Photon transport in `lib/server/photon.ts` already sends to any space by ID: `instance.space.get(spaceId)` and then `space.send(...)`. Group sends need no new transport path, only the group's sealed space ID.
- **SDK.** `@spectrum-ts/imessage` 12.14.0 lists a group's members (`getMembers`), reports membership and name changes as inbound messages whose content is `addMember`, `removeMember`, `leaveSpace` or `rename` (from iMessage's `participantAdded`, `participantRemoved` and `participantLeft`; the line's own actions are not echoed), carries `mentions` with each mention's address, and leaves a group with `space.leave()`, which sends `leaveSpace` content, is fire-and-forget and produces no message. It reports no member display names. Whether Photon's webhook forwards the membership messages is not known; if it does, the receiver already stores them as receipts with that `content_type`.
- **KakaoTalk groups.** `kakaotalk_groups`, `kakaotalk_group_messages` and `kakaotalk_room_meetings`, the `kakaotalk_group` principal and the `group_chat` audience hold the KakaoTalk behavior this change reuses. Those tables are keyed by a room hash. A context row holds only a sealed `name: text` line, with no sender column. The outbox allows `leave_room` rows only on KakaoTalk (`imessage_outbox_kakaotalk_kinds`). `receiveGroupMessage` answers a call only in a titled group or while `KAKAOTALK_ROOM_MEETINGS` is on, because an untitled KakaoTalk group needs the relay's window check. Calls that arrive within `KAKAOTALK_GROUP_BATCH_SECONDS` of a waiting input join it, and `startGroupTurn` (`kakaotalk-group-turn.ts`) runs one turn for the batch. A group session's tools come from `agent/lib/group-chat-tools.ts`: none while room meetings are off, and the room tools while they are on.
- **Room lines.** `ROOM_LINES` in `lib/server/channel-texts.ts` already has nameless forms: `callerWho` falls back to "부른 분" and `organizerWho` (#689) to "모임을 부른 분" when the name is null.
- **Outbox retries.** The day-long retry of rows the relay could not start (#696) lives in `kakaotalk-outbox.ts` and applies to KakaoTalk rows only. The iMessage outbox keeps its own rule: an uncertain send is never repeated.

## Goals / Non-Goals

**Goals:**
- One group model behind both transports, so that a room rule changed later changes it for both channels.
- iMessage-specific behavior only where the transport differs: identity, names, mentions, sending, leaving and member count.

**Non-Goals:**
- WhatsApp groups, and group messages over SMS.
- Changing `kakaotalk-group-room-only`: an iMessage host's 1:1 chat still creates `group-scheduling` links.
- Creating a group, or adding members to one, from the service.
- Renaming the `kakaotalk_*` tables and modules. A later maintenance change can do that once both open KakaoTalk changes are archived.

## Decisions

### 1. One group model, two transports

`kakaotalk_groups` gains `channel text not null default 'kakaotalk' check (channel in ('kakaotalk', 'imessage'))`. `room_hash` stays unique by itself: both channels hash into the `space` namespace, but `channelHash` prefixes KakaoTalk values with `kakaotalk:`, so the two channels cannot collide. `room_ciphertext` holds the Photon space ID for an iMessage group. `open_chat` stays null for iMessage groups and counts as "not an open chat". `kakaotalk_group_messages` and `kakaotalk_room_meetings` need no column of their own, because they reach the channel through `group_id`. The `kakaotalk_group` principal and the `group_chat` audience are reused as they are, and the principal's ID is the group row.

In `imessage-receipts.ts` the group branch becomes `receipt.spaceType === "group" && groupsOn(receipt.channel)`. `groupsOn` is always true for KakaoTalk and follows `IMESSAGE_GROUPS` for iMessage. `handleRoomMessage` runs only in `meetings` mode, and `receiveGroupMessage` gets `roomMeetings` from that mode for an iMessage group, so the group session's tools follow it. The sender passed on is the receipt's sender hash, not a KakaoTalk user hash, and the name passed on is null. Batching is shared unchanged. The title gate in `receiveGroupMessage` applies only to KakaoTalk: an iMessage group is addressed by its space, so a call in an untitled iMessage group is answered in chat mode too.

Rejected:
- Separate `imessage_groups` tables, which would duplicate every room rule and its tests.
- Renaming now, which would conflict with the two KakaoTalk changes still open.

### 2. The sender and the host

The organizer hash is the receipt's `sender_hash`, which is already `channelHash(key, "imessage", "sender", normalizedSender)`. Host recognition looks it up in `imessage_bindings` (an active binding on the iMessage channel with that sender hash) instead of `kakaotalk_identities`. Photon's sender is a number or an Apple ID that Apple delivered, and no profile name decides it, so the claim path of `group-chat-scheduling` is not needed. Claim lookups and the `맞아` command are skipped when the group's channel is iMessage. The organizer limits (three live meetings, five starts a day) count by `organizer_hash`. KakaoTalk and iMessage hashes never match, so a person who uses both channels is counted on each separately. That is accepted.

### 3. No member names

KakaoTalk relay events carry a display name, and the room lines and model inputs use it. iMessage gives none, and a number or Apple ID would expose a member to the model and, through the model's reply, to the room. `kakaotalk_group_messages` gains `sender_hash_ciphertext`, the sealed sender hash, null for KakaoTalk rows, deleted with the row. The call's input builder unseals it and numbers senders by first appearance within that input: `멤버 1`, `멤버 2` and so on. The sealed context line holds only the text. Labels are not stable across calls. That is accepted, because context lasts at most 24 hours and nothing in the room depends on a label. Room lines that take a caller or organizer name already fall back to "부른 분" and "모임을 부른 분" when it is null, so an iMessage group passes null and no new template is needed; the organizer name a KakaoTalk room meeting's binding stores (#689) stays null for an iMessage meeting. `group-room-answers.ts` and the introduction already work with a host display name or none.

### 4. Calls

`inboundMessage` also reads the message's mentions (address, start, length), from `message.mentions`, where the Spectrum SDK puts them beside the content, or from `message.content.mentions`. The offsets are UTF-16 code units, as Apple's NSRange gives them; if any mention cannot be placed exactly (out of range, overlapping, splitting a surrogate pair, malformed), the text is not kept at all, because a member's span left in place could show a number. A mention whose address normalizes to the group space's own `phone` (the pool number the line uses in that group, never `PHOTON_LINE_NUMBER`) counts as a call. When it starts at offset 0, it counts as a name at the front of the message, so `group-chat-scheduling`'s "names it at the front or mentions it with `@`" holds. The line's mention span is replaced by one space before the terms parser reads it, so the words on either side never join. Every other mention span is replaced by `@멤버` before the text is kept, sealed or sent to a model, because the span shows whatever the sender's phone calls that person, which can be a number or an email. Mention addresses are not stored. The name rule (`KAKAOTALK_GROUP_NAMES`, longest name first, Korean particles) is shared unchanged.

### 5. Sending and leaving

A group reply is a `turn` row with no binding, as on KakaoTalk, whose recipient is the group's sealed space ID. The iMessage outbox claims rows for iMessage groups. The Mac relay's claim stays limited to KakaoTalk rows, keyed by the group's channel. Truthful delivery is the outbox's existing rule: `accepted` only on Photon's acceptance, and an uncertain send is never repeated. The cut for group replies (no `/app` link) is shared.

`/kickout` queues a `leave_room` row, which needs `imessage_outbox_kakaotalk_kinds` widened to `channel in ('kakaotalk', 'imessage')`. The iMessage outbox runs it as `space.leave()` after posting the goodbye; an error from the call counts as refused. iMessage allows leaving only some groups, typically ones with at least four members, all on iMessage. A refused leave gets one fixed line ("그룹 정보에서 Thyme을 빼 주세요") and the host notice, and the group stays live. A leave that Photon accepts sets `left_at` at once. A membership message (a `messages` event whose content is `addMember`, `removeMember` or `leaveSpace`) that removes the line, when the webhook carries one, sets it too. KakaoTalk's window checks (design 7 and 10 of `group-chat-scheduling`) do not apply, because Photon addresses the space exactly.

### 6. Member count

At a group's first message, and after each membership message (a `messages` event whose content is `addMember`, `removeMember` or `leaveSpace`), the receipt job reads `getMembers` and stores the count in `member_count` and `member_count_at`. On a shared line `getMembers` returns the full roster, the line included, so the line's own entry (the space's `phone`) is taken out and then one is added for the line, which gives the same count whether the line is listed or not. Addresses are counted and dropped. If the webhook does not deliver membership messages, the count is read again when it is older than an hour on a call that needs it. Task 2.1 settles which way it works.

### 7. The switch

`IMESSAGE_GROUPS` takes `off` (the default, and the value for any unknown string), `chat` or `meetings`. It is read where `KAKAOTALK_ROOM_MEETINGS` is read and is independent of it. Turning it off while a meeting is live stops room handling and posts for that room's channel. The meeting keeps working on its link, as a detached room does.

### 8. Limits

`KAKAOTALK_GROUP_DAILY_REPLIES` applies per group on both channels. `KAKAOTALK_GROUPS_DAILY_REPLIES` and the groups' model allowance count both channels together, because they bound spend, not channel load. The `group` admission scope is reused.

## Risks / Trade-offs

- [The shared Photon line may refuse to post in a group it was added to, or in one with SMS members] → Task 1.2 checks this on a real group before the switch goes on in any shared environment. The receipt path does nothing visible until then.
- [Membership messages may not reach the webhook] → The member count falls back to a fresh read on a call (design 6). A removal not seen leaves `left_at` unset, so the next send fails at Photon and is recorded as rejected, with no retry.
- [On a shared line, members who never registered may not reach the project] → The spec covers only the messages Photon delivers. If task 1.2 finds that unregistered members' messages never arrive, the team decides in Q2 whether a group is worth supporting on a shared line or needs a dedicated line.
- [Anyone can add the line to a group, and every member's text then reaches the service] → The switch is off by default. Q1 needs a team answer before any shared environment turns it on, and the privacy policy changes first.
- [`kakaotalk_*` names now hold iMessage rows] → A comment on each table says so, and the directive in the commit records the rename for later.

## Migration Plan

1. Add the `channel` column with its default, so every existing row is KakaoTalk. No backfill is needed. Generate the migration with pg-delta and reset locally.
2. Ship the code with `IMESSAGE_GROUPS` unset (`off`). Behavior is unchanged.
3. After task 1.2 and the team's answers to Q1 and Q3, set `chat`, then `meetings`, in Production.

Rollback: set `IMESSAGE_GROUPS=off`. The column can stay.

## Open Questions

- Whether Photon's webhook delivers membership messages (`addMember`, `removeMember`, `leaveSpace`), or only the SDK's stream does. This changes only design 6's fallback, not the specs.
- Whether the greeting a KakaoTalk group gets when the account is invited (FR-45) can be given on iMessage. It needs an `addMember` message that shows the line was added; without one, an iMessage group gets no greeting and starts at its first call. Task 1.2 answers it with design 6's question.
