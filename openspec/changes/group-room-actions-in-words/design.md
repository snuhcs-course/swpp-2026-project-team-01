# Design

## Context

`group-chat-scheduling` [design 7](../group-chat-scheduling/design.md#7-the-group-conversation) keeps the room's close, cancel, book and stop commands away from the model, so that nothing a member plants in the room can reach them through it, and gives the group conversation only a tool that starts a meeting and two that read. Design 18 let the organizer pick an option in words, as a pattern over one message, "still before the model, still the organizer's alone".

The owner now wants those actions in words, except the truly dangerous. Taking the model out of the loop was one way to hold two properties: only the right person acts, and nothing irreversible happens on a misreading. This change holds them where they can be checked, on the server, and lets the model do what only it can: read plain words.

## 1. Two rules replace "no tool"

1. **The actor comes from the server.** Each tool reads the sender of the message the turn answers from that message's own relay event: the keyed hash of `senderUserId`, kept with the call (`keepCall`) while its turn runs, read through the session's current input, as `start_group_meeting` reads its organizer (`callingMessage`, `groupTurn` in `kakaotalk-room-tools.ts`). No tool has a sender argument, and the schemas are tested to hold none. Organizer-only actions then compare that hash with the meeting's organizer, with `organizerOf`, exactly as `handleRoomMessage` does for the fixed commands, and return a refusal result that the account relays. A display name never counts. So whatever the model is told by anyone's text (a quoted line, a reported request, a planted instruction), an organizer-only action runs only when the organizer's own message called the account.
2. **Irreversible actions need a confirmation in words from the same member.** Booking sends invitations, cancelling closes the link and the requests, and stopping silences the account in the room until the organizer calls it again. Each runs only when the same sender asked for the same action in an earlier call within 10 minutes (`ASK_MINUTES`) and confirms in a later one. Closing early, the next options and the account confirmation are not irreversible in that sense, or are themselves a confirmation (`맞아`), and run at once.

What the model can still do wrong is act for its sender on a misreading of their words. The first rule cannot stop that; the second makes it cost one more message, for the three things that cannot be taken back. A confirmation cannot come from anyone else, since the confirming call must itself have that sender.

Residual risk, accepted for the three that run at once: a planted line in the room's earlier messages might make the model call close early, more options or the account confirmation while it answers the organizer's own, unrelated call. Instructions and an unrun eval (`evals/group-chat/actions.eval.ts`) address it; the server cannot tell, because the organizer is the sender. A closed meeting cannot be reopened, but nothing else is lost.

## 2. The confirmation, without a schema change

The service needs to know that this sender asked about this action earlier. Candidates:

| State | Why not |
|---|---|
| `app.conversation_inputs` of the group (the recorded inputs) | Hold the group's text with display names, not the sender's hash. A name is not an identity, so matching on it would let a copied name confirm. |
| The model's recorded tool results | Held by eve's runtime, not by the service, and carry no sender. |
| `app.kakaotalk_room_meetings` | No column to hold an ask, and a schema change is not possible without Docker. |
| `app.jobs` | A job needs a handler; an ask is not work. |
| **`app.kakaotalk_group_messages`** | Already holds, per group, sealed rows that the sweep deletes after 24 hours and that `dropGroupContext` deletes when a meeting is booked or cancelled, among them a call's own facts: its sender's hash, with a mark no context line can start with. |

The last is used. An ask is a row with `receipt_id` a UUID derived from the group, the sender's hash and the action (`askReceipt`), and a body that begins with a control character as a call's facts do (`\u0001ask:`) and holds the sender's hash, the action (`book:2`, `cancel`, `stop`), the meeting and the receipt of the calling message that asked. `readContext` and `readCallContext` skip every marked row, so it is never context for the model. It holds no message text. A new ask replaces the member's earlier ask of the same action.

`takeConfirmation` runs under the room's group row lock and accepts only when the row is within 10 minutes, the hash, action and meeting all match, and the receipt of the confirming call is **not** the receipt of the call that asked, so a confirmation inside the call that asked, however the model calls the tool, is refused and asks again. An accepted ask is not deleted but marked with the tool call that used it (`ctx.callId`): a replay of that tool call (a Workflow step that re-runs) finds it and returns "already done" instead of asking again, and any other call finds it used. It goes with the group's kept messages at the meeting's end, or after 24 hours.

If the meeting changes (a replacement, a booking, a cancel), the ask names the earlier meeting and matches nothing; `dropGroupContext` also deletes it.

## 3. Tools and shared internals

`roomActionForTool(deps, call, action, input)` is the one entry. In one transaction, in the fixed commands' lock order (the room's group row, the room's binding row, the meeting): the actor is read; a batch (`holdsSeveralCalls` on the input) acts for nobody; a room that is not live, an open chat, a left room or a phone relay does nothing; an organizer-only action by anyone else is refused; and a call that already has its fixed line posted changes nothing more. A booking is checked against the options the room was shown before it is asked about, so the question is never one that cannot be done. Then the action runs through the same functions as the command:

| Tool | Command | Shared internal |
|---|---|---|
| `group_meeting_book` | `<n>번으로 확정` | `confirmFromRoom` (the choice job, `choice:<receipt>` dedupe) |
| `group_meeting_close` | `<name> 마감` | `closeFromRoom` |
| `group_meeting_more_options` | `<name> 더` | `moreFromRoom` |
| `group_meeting_cancel` | `<name> 취소` | `cancelRoomMeeting` (extracted from `handleRoomMessage`, with the stuck-booking job) |
| `group_meeting_stop` | `<name> stop` | `stopRoom` (extracted, with the pending-call withdrawal) |
| `group_meeting_confirm_account` | `<name> 맞아` | `confirmClaimFromRoom` |

Each of those functions gained an optional trailing `inputId`, so a refusal or confirmation line that the action posts is recorded for the call's input and stands in for the model's reply, as the start's lines do. The key of every line and job is the call's receipt, so a replayed tool call posts and queues nothing twice (`recordOutbound` and `publishJob` dedupe), and the booking's effect on Google stays an application job (the choice job), never done in the tool.

`lockGroupCalls` (design 9) is not taken: it orders the receipt job against a room call's job when each records or joins an input, and "an input is joined or recorded on its own connection, which never takes this lock". A tool runs in a turn, creates no input and, like `start_group_meeting`, takes the room's group row first.

Fixed lines that belong only to the question (what the account asks) are not fixed: the account asks, in its own words, from the tool's result, and the service checks the answer. Fixed lines are what the action posts (the closing, the options, the cancel, the confirmation).

## 4. What stays as it was

- The fixed commands run before the model, whether or not a call, with no question. An organizer's `1번으로 할게요` (design 18) is still such a command. The question is for the words that are not.
- `/kickout` and `/help`, `/guide`, `/도움말` stay exact: leaving the room is not something a model should reason about, and the help takes no model. Stop in words never makes the account leave.
- A non-organizer's organizer commands are still ordinary messages; they now reach the model, which asks the tool, which refuses.
- A call in a room with no live meeting still starts one before the model (design 13), and the organizer's call in a detached room still re-attaches it.

## 5. Privacy

The question is a new kept record, short-lived and without text: the keyed hash of the sender's user ID, the action, the meeting, sealed with the key of the group's other kept rows, read for 10 minutes and deleted when the meeting is booked or cancelled and after 24 hours at most. The privacy page's KakaoTalk group paragraph says so in English and Korean.

## 6. Risks and open points

- **A yes the model reads wrongly.** The organizer's "응" to a question about something else might be read as a yes to the booking; the confirming call must name the same option, and the first call returned the exact option and time. If the owner wants a fixed question line instead of the model's, the ask can post one.
- **Two organizers' window.** An ask is per sender, so two members' asks do not collide.
- **Open for the owner or a teammate:** the 10-minute window; whether `group_meeting_confirm_account` should also need a question; whether stop should need one from the organizer, who can re-attach at will.
- **The model's tool set grows** from three to nine in a bound room; the eval cases (unrun) are the first check of its choice.
