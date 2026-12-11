# Proposal

Tracking issue: #698.

This change builds on [`kakaotalk-group-conversations`](../kakaotalk-group-conversations/proposal.md) and [`group-chat-scheduling`](../group-chat-scheduling/proposal.md). Both are implemented on `main` and not yet archived, so their requirements are not in the main specs yet. This change is archived after them. [`kakaotalk-group-room-only`](../kakaotalk-group-room-only/proposal.md) stops group links from a host's KakaoTalk 1:1 chat and leaves iMessage hosts' group links as they are; this change does not alter that.

**Status: proposed on 2026-11-30 from the repository owner's request ("아이메시지 그룹챗도 카톡처럼 되게"), and re-checked against `main` on 2026-12-11 (after #696). No teammate has reviewed it. Choices the request left open are marked proposed under [Decisions](#decisions). Implementation waits for the device check of task 1.2 and the answer to Q2.**

## Why

A KakaoTalk group with the product's account in it can call Thyme, chat with it and start a group meeting in the room. An iMessage group with the product's Photon line in it gets nothing: [`host-imessage-channel`](../../specs/host-imessage-channel/spec.md#requirement-no-session-for-unlinked-or-group-senders) says group conversations receive nothing. The transport does not stop this. Photon already delivers group messages to `/photon/webhook` with `space.type = "group"`, and the receiver stores them as receipts. The Spectrum SDK (`@spectrum-ts/imessage` 12.14.0) can send to a group space, list its members, report membership changes and leave the group. The owner wants iMessage groups to work the way KakaoTalk groups do.

One limit is not settled. On Photon's shared lines only registered users' messages reach the project, and each user texts a number from a shared pool (`lib/server/photon.ts`). A member who never linked iMessage may never reach the webhook, and the line in a group is the pool number of whoever added it. Task 1.2 checks this on a real group first, and Q2 asks what follows.

## What Changes

- **Group conversations on iMessage.** Every iMessage group the line is in gets the group conversation of `kakaotalk-group-conversations`: it is owned by no host and has no tools, keeps uncalled messages as context for up to 24 hours, answers only when called, batches calls that arrive close together into one turn and one reply (`KAKAOTALK_GROUP_BATCH_SECONDS`), and has the same daily limits and model allowances. In chat mode it has no tools; in meetings mode it gets the room tools that `group-chat-scheduling` gives a KakaoTalk group. Groups on both channels share the cross-group limits.
- **Room meetings on iMessage.** The room meetings of `group-chat-scheduling` work in an iMessage group: a call in a room with no meeting starts one, and the group gets the done count, the options, the organizer's confirmation, stop, cancel and `/kickout`, with the same "What the room sees" bounds.
- **Who the sender is.** Photon's sender (an E.164 number or an Apple ID) identifies the organizer. A sender whose keyed hash matches an active iMessage binding is that binding's host. No claim link, claimed identity or `맞아` exists on iMessage.
- **No member names.** iMessage reports no profile name, so the room and the model never see a member's number or Apple ID. Senders in a call's input are labelled by order of first appearance (`멤버 1`, `멤버 2`), and fixed lines that name the caller or the organizer on KakaoTalk use their nameless forms here ("부른 분", "모임을 부른 분").
- **Sending and leaving.** Replies go to the group's Photon space, so an untitled group works and no window check is needed. `/kickout` makes the line leave through Photon. If iMessage refuses the leave, the room gets one line saying a member can remove the line.
- **Calls.** The deployment's names call Thyme as they do on KakaoTalk, and so does an iMessage mention of the line's own address.
- **A switch.** `IMESSAGE_GROUPS` is `off` (the default), `chat` or `meetings`. Off keeps today's rule that groups get nothing.
- **Unchanged.** A link code sent in a group still only voids its attempt, with no reply. WhatsApp groups and SMS still get no group handling. Tapbacks, outbound echoes and non-text messages in a group do nothing.
- **Privacy.** The privacy policy names what iMessage groups send to the service and how long it is kept.

## Decisions

All proposed on 2026-11-30. None has had a teammate review.

| # | Decision | Choice |
|---|---|---|
| D1 | Scope ([design 1](design.md#1-one-group-model-two-transports)) | Every iMessage group the line is in, every member's text, under the same rules as a KakaoTalk group. Rejected: only groups that a linked host started, which would leave a group with no host without meetings, unlike KakaoTalk |
| D2 | Storage ([design 1](design.md#1-one-group-model-two-transports)) | The group tables and the group principal gain a `channel`. iMessage groups use the same conversation, context, room meeting and limit code. Rejected: parallel `imessage_group*` tables, which would copy every room rule; renaming the `kakaotalk_*` tables now, which would churn two changes that are still open |
| D3 | Identity ([design 2](design.md#2-the-sender-and-the-host)) | The organizer is the keyed hash of Photon's `message.sender.id` in the iMessage namespace. A hash that matches an active iMessage binding is that host. There are no claimed identities. Rejected: claim links, which `group-chat-scheduling` D17 already retired for new starts |
| D4 | Names ([design 3](design.md#3-no-member-names)) | Members are never named by handle. Inputs label them `멤버 n`, and fixed lines leave the caller unnamed. Rejected: the last four digits, which still identify a member to the others and the model |
| D5 | Calls ([design 4](design.md#4-calls)) | The names in `KAKAOTALK_GROUP_NAMES`, by the same rule, or an iMessage mention whose address is the group space's own number. Every other mention is replaced by a neutral label, because its text can show a number |
| D6 | Delivery ([design 5](design.md#5-sending-and-leaving)) | A group reply is a `turn` row with no binding for the group's sealed space, sent by the iMessage outbox. Uncertain sends are never repeated |
| D7 | Leaving ([design 5](design.md#5-sending-and-leaving)) | `/kickout` leaves through Photon. If the leave is refused, the room gets one line and the host, if any, is told |
| D8 | Member count ([design 6](design.md#6-member-count)) | Read from the group's member list at its first message and after each membership change, with the line counted once whether or not the list names it |
| D9 | Switch ([design 7](design.md#7-the-switch)) | `IMESSAGE_GROUPS=off|chat|meetings`, default `off`, apart from `KAKAOTALK_ROOM_MEETINGS` |
| D10 | Limits ([design 8](design.md#8-limits)) | Per-group limits as on KakaoTalk. The 300-call daily limit and the $20 allowance cover groups on both channels |

## Unresolved decisions for the team

| # | Question | Why it blocks |
|---|---|---|
| Q1 | Is it acceptable that every member's iMessage text, and a keyed hash and sealed copy of their number or Apple ID, reach the service when anyone can add the line to a group? | It reverses the iMessage spec's group rule and the "group conversations get nothing" line of FR-26, and the members did not choose the product |
| Q2 | On a shared Photon line, do members who never registered reach the webhook, and can the line post in, and leave, a group someone added it to, SMS members included? If unregistered members do not reach it, is a shared-line group worth supporting, or does this wait for a dedicated line? | Shared lines deliver only registered users' messages and refuse first messages to numbers that have not written. Nothing has been tried on a real group (task 1.2) |
| Q3 | Is iMessage group support in the release, or off in Production like KakaoTalk was until its review? | iMessage is in the initial release and KakaoTalk is not, so turning this on changes release scope in the [PRD](../../../documentations/02_product_requirements.md#outside-the-initial-release) |

## Capabilities

### New Capabilities

- `imessage-group-chats`: iMessage groups the Photon line is in, covering group conversations, room meetings, the sender identity, unnamed members, sending, leaving and the switch, as differences from the KakaoTalk group behavior.

### Modified Capabilities

- `host-imessage-channel`: "No session for unlinked or group senders" changes so that a group's messages go to `imessage-group-chats` when the switch is on, and still never reach a host's session.

## Impact

- **Code:** `lib/server/photon-receiver.ts` (mentions), `imessage-receipts.ts` (route iMessage group receipts), `kakaotalk-groups.ts`, `kakaotalk-group-turn.ts`, `kakaotalk-room-*.ts`, `ROOM_LINES` in `channel-texts.ts` and `group-room-answers.ts` (channel-aware names and lines), `agent/lib/group-chat-tools.ts` (room tools by channel), `imessage-outbox.ts` and `photon.ts` (group sends, leave, member list), `model-limits.ts`, `agent/instructions/group-chat.ts`.
- **Schema:** `channel` on `kakaotalk_groups` with a check; a sealed sender hash on `kakaotalk_group_messages`; `leave_room` allowed on iMessage outbox rows; no data change for KakaoTalk rows.
- **Configuration:** `IMESSAGE_GROUPS` in `.env.example` and the provider setup.
- **Documents:** the privacy policy, the PRD (FR-26 and FR-45, AC-17), the provider setup, the agent configuration and the decision log, with Korean mirrors.
