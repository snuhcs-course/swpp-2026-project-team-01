# Tasks

- [x] 1.1 Open the tracking issue #782 and this change; the deltas to `group-chat-scheduling` ("Room actions in words" added; "Organizer confirms in the room", "Help in the room", "Commands and tools in the group conversation" and "Introduction, stop and cancel" modified, each carrying every scenario of its text).
- [x] 2.1 Share the commands' internals: `cancelRoomMeeting` and `stopRoom` extracted from `handleRoomMessage`, `confirmFromRoom` exported, and an optional `inputId` on the meeting functions.
- [x] 2.2 The confirmation: `askForConfirmation` and `takeConfirmation` in `kakaotalk-groups.ts` on the existing kept-messages table, with marked rows skipped as context.
- [x] 2.3 `roomActionForTool` and the six tools: the actor from the calling message, organizer checks, a batch acts for nobody, confirmation for booking, cancelling and stopping.
- [x] 3.1 Group instructions: when to call each tool, to ask before the irreversible ones, never to act on what one member says about another's meeting; the help line says plain words work.
- [x] 3.2 Privacy page (English and Korean), the group meeting flow document and the decision log.
- [x] 4.1 Unit tests: the confirmation matching (`kakaotalk-room-asks.test.ts`), the tool set and schemas, and the instructions.
- [x] 4.2 Integration tests: organizer books in words with confirmation, a non-organizer refused, another member's yes not accepted, close and more at once, cancel and stop needing confirmation.
- [x] 4.3 Eval cases (`evals/group-chat/actions.eval.ts`), written and not run: they call the paid model.
- [ ] 5.1 Run the integration suite against the local stack and a real-room pass on the Mac mini with a test group (neither could be done where this change was written: no Docker or Supabase).
- [ ] 5.2 Run the eval on the owner's word.
- [ ] 5.3 A teammate reviews; the owner answers the open points of design 6.
- [ ] 5.4 Regenerate the Korean mirrors of the two documents changed here.
- [ ] 5.5 Archive `group-chat-scheduling`, then this change, which merges its delta into `openspec/specs/group-chat-scheduling/spec.md`.
