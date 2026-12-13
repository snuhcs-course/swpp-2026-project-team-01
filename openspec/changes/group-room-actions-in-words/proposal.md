# Proposal

Tracking issue: [#782](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/782). Builds on [`group-chat-scheduling`](../group-chat-scheduling/proposal.md) ([#502](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/502), unarchived), whose room commands it extends.

**Status: asked for by the repository owner, not yet reviewed by a teammate.**

## Why

In a KakaoTalk group the account runs the room's meeting, but what the organizer can do with it works only as exact fixed commands (`2번으로 확정`, `Thyme 마감`, `Thyme 더`, `Thyme 취소`, `Thyme 맞아`, `Thyme 그만`), which `group-chat-scheduling` design 7 keeps away from the model on purpose: no instruction planted in the room's messages could then close, cancel, book or detach anything through it. The cost is that a member who asks naturally ("타임래빗, 2번 시간으로 정하자", "Thyme 이제 그만 받고 마감해줘", "타임래빗 이제 이 방에서는 조용히 해줘") gets a reply telling them what to type.

The owner wants everything except truly dangerous things to work in words. The danger design 7 guarded against is not the model itself but the model acting for the wrong person or on text that is not its sender's request, and a model acting where nothing can be taken back. Both can be held on the server instead.

## What Changes

- **Six tools for the room's actions in words**, offered while the room has a live binding: `group_meeting_close`, `group_meeting_more_options`, `group_meeting_confirm_account`, `group_meeting_book`, `group_meeting_cancel` and `group_meeting_stop`. Each shares the fixed command's internals (`confirmFromRoom`, the choice job, `closeFromRoom`, `cancelRoomMeeting`, `stopRoom`, ...), so a booking in words is the same job under the same locks as `2번으로 확정`.
- **The actor comes from the server.** Each tool takes the sender of the message the turn answers, read from that message's own relay event as the fixed commands read it, with no sender argument. Organizer-only actions check the organizer server-side and return a refusal the account relays. A call that came together with others (a batch) acts for nobody.
- **Irreversible actions need a confirmation in words.** Booking (it sends invitations), cancelling and stopping run only when the same member, in a later call, confirms what they were asked: the first call changes nothing and returns the question, and the tool acts only when called again with the confirmation by that same sender within 10 minutes. Closing early, the next options and the account confirmation (`맞아`) run at once.
- **No schema change.** The question is kept as a sealed row in `app.kakaotalk_group_messages`, the table that already holds a call's facts, with no message text.
- **Unchanged.** The fixed commands stay the fast path, with no question. `/kickout` and `/help`, `/guide` and `/도움말` stay exact. The relay is not touched and needs no redeploy.
- **Copy.** The group instructions say when to call each tool and to ask before the irreversible ones; the room's help line says plain words work.

Superseded by this change: the rationale of `group-chat-scheduling` [design 7](../group-chat-scheduling/design.md#7-the-group-conversation) ("the conversation has no tool that claims, closes, books, cancels") and of [design 18](../group-chat-scheduling/design.md#18-the-organizer-picks-an-option-in-words-2026-12-04) point 3 ("still before the model"). The fixed pick in words of design 18 stays as it is.

## Impact

- `lib/server/kakaotalk-room-tools.ts` (`roomActionForTool`), `agent/lib/group-chat-tools.ts` (the tools), `agent/instructions/group-chat.ts`.
- `lib/server/kakaotalk-room-commands.ts` and `lib/server/kakaotalk-room-meetings.ts`: shared internals (`cancelRoomMeeting`, `stopRoom`, `confirmFromRoom` exported, an optional input to name the call).
- `lib/server/kakaotalk-groups.ts`: the question (`askForConfirmation`, `takeConfirmation`).
- `lib/server/channel-texts.ts`: the help line.
- Privacy: `apps/web/app/privacy/page.tsx`, English and Korean: the question is a new, short-lived record.
- Docs: `documentations/user_experience/07_group_meeting_flow.md`, the decision log. The Korean mirrors of these two documents need regenerating.
- Tests: `lib/server/kakaotalk-room-asks.test.ts`, `agent/lib/group-chat-tools.test.ts`, `agent/lib/group-chat-instructions.test.ts`, `tests/integration/group-chat-room-conversation.test.ts` (new describe), and unrun evals `evals/group-chat/actions.eval.ts`.

## Dependencies

The requirements this change modifies ("Organizer confirms in the room", "Help in the room", "Commands and tools in the group conversation", "Introduction, stop and cancel") are still in the unarchived `group-chat-scheduling` change, whose capability has no main spec yet (`openspec validate` says so for the delta). **Archive `group-chat-scheduling` first**, then this change: archiving this one earlier would fail. The wording of `group-chat-scheduling`'s `group-scheduling` delta, "the organizer's fixed confirmation in the room SHALL count as the host's choice", is read to include a confirmation in words, which books through the same choice. `kakaotalk-group-conversations` says a group's session "has no tools"; `group-chat-scheduling` already modified that, and this change adds to it.

## Decisions

The owner asked for plain words on 2026-12-13, except for truly dangerous things. The choices below are this change's reading of that ask and are open to the owner and a teammate:

| # | Choice | Alternatives |
|---|---|---|
| D1 | The actor is the calling message's sender, and organizer-only actions are checked on the server | Trust the model to refuse; keep the model away from actions |
| D2 | Booking, cancelling and stopping need the same member's yes in a later call within 10 minutes; closing, more options and `맞아` run at once | Confirm everything; confirm nothing |
| D3 | The question is a sealed row in the group's kept messages, no schema change | A new table or column; a job row; the conversation's recorded inputs |
| D4 | A batch of calls acts for nobody | Act for the first call of a batch |
| D5 | The fixed commands stay with no question | Ask for them too |
