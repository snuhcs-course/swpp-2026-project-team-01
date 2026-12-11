# Tasks

## 1. Decisions and device check

- [ ] 1.1 Record (tracking issue #698 is open and named in `proposal.md`) the team's answers to Q1 and Q3 in the proposal and the [decision log](../../../documentations/technical_specification/08_decision_log.md). Done when the proposal's status line names the answers.
- [ ] 1.2 On a real iPhone, with the user's approval, add the Photon line to a test group of three iMessage members, one of whom never registered with Photon, and to a group with one SMS member. Record whether each member's group message reaches the webhook, which number the line uses in the group, whether `space.send` posts there, whether `space.leave()` succeeds or is refused, and whether membership messages (`addMember`, `removeMember`, `leaveSpace`) reach the webhook, in the [provider setup](../../../documentations/technical_specification/03_provider_setup.md). Done when the record holds these outcomes for both groups and the proposal's Q2 is answered from them. Tasks 2 to 5 wait for it.
  - Not run yet (2026-12-11). Until it is, only what holds whatever its answer is built, all behind `IMESSAGE_GROUPS=off`: parts of 2.1 and 2.3, and 2.2. The probe now reads mentions from `message.mentions`, where the SDK puts them, as well as from the content. The check should also log a mention's raw `start` and `length` after an emoji and Korean text, to confirm the offsets are UTF-16 code units, and the form of the line's address in a mention.

## 2. Receiving and storage

- [ ] 2.1 Add `channel` to `kakaotalk_groups` with its check and a table comment, `sender_hash_ciphertext` to `kakaotalk_group_messages`, and `imessage` to the channels `imessage_outbox_kakaotalk_kinds` allows for `leave_room`; generate the migration with `supabase db schema declarative sync --name imessage_group_channel --no-apply`, review it, run `supabase db reset --local`, and extend the pgTAP tests for the three checks. Done when `supabase test db` passes.
  - `channel` and its check landed before task 1.2 (`20261211125935_imessage_group_channel`, pgTAP in `kakaotalk_channel.test.sql`). `sender_hash_ciphertext` and the `leave_room` widening wait for 1.2.
- [x] 2.2 Read `mentions` in `inboundMessage`, keep only a flag for a mention of the line and its offset, and parse membership messages (`addMember`, `removeMember`, `leaveSpace`) if task 1.2 found them on the webhook. Compare a mention with the group space's own number, and replace every other mention span with `@멤버`. Done when unit tests in `photon-receiver.test.ts` cover a mention of the line, a mention of another member whose text is a phone number, and a membership change.
  - Landed before task 1.2: `inboundMessage` reads mentions from `message.mentions` or `message.content.mentions` as UTF-16 offsets, replaces the line's span with one space, keeps no text when any span cannot be placed exactly (fails closed), and reduces membership content to its kind, its size and whether it names the line, for group spaces only. Nothing reads the new fields while the switch is off; keeping the flag with the receipt comes with 2.3's routing.
- [ ] 2.3 Add `IMESSAGE_GROUPS` (`off`, `chat`, `meetings`; default and unknown values `off`) to the env reader and `.env.example`, and route iMessage group receipts through the group branch of `imessage-receipts.ts` only when it is on. Done when an integration test shows nothing stored as context with the switch off, a group answer in `chat` mode, a call in an untitled group answered in `chat` mode, and a link code in a group still voiding its attempt with no reply.
  - The switch (`lib/server/imessage-group-switch.ts`) and `.env.example` landed before task 1.2, with `tests/integration/imessage-group-switch.test.ts` as a regression guard: with the switch off, unset, or `chat` while nothing reads it yet, a group text, call, mention of the line, membership change and linked host's message are ignored and nothing is kept or queued, and a group link code still voids its attempt. The routing and the `chat` cases wait for 1.2; wiring the switch must update that file's `chat` case.

## 3. Group conversation

- [ ] 3.1 Create iMessage groups with `channel = 'imessage'` in `kakaotalk-groups.ts`, make the title gate apply only to KakaoTalk, keep the sealed sender hash with each context row, label input senders `멤버 n`, update `agent/instructions/group-chat.ts` so the model never asks for or repeats a member's number, and treat a mention of the line as a call. Done when unit tests cover the label order and show that no number or Apple ID appears in an input, and an integration test covers context then a call.
- [ ] 3.2 Count the cross-group daily limit and the groups' model allowance over both channels. Done when an integration test shows a call in an iMessage group kept as context once KakaoTalk and iMessage calls together reach the limit.

## 4. Sending and leaving

- [ ] 4.1 Let the iMessage outbox claim group `turn` and post rows by the group's sealed space ID, and keep the Mac relay's claim to KakaoTalk groups. Done when integration tests against the Photon stand-in show a group reply sent to the group's space, never to a 1:1 space, and an uncertain send not repeated.
- [ ] 4.2 Run `/kickout` as a Photon leave after the goodbye, set `left_at` when Photon accepts the leave or a membership change removes the line, and post the fixed line and the host notice when the leave is refused. Done when integration tests cover a leave that succeeds, a refused leave with its host notice, a removal by a member, and the line being added back.
- [ ] 4.3 Read the member count from the group's member list at its first message and on a membership change, with the one-hour fallback of design 6. Take the line's own entry out of the list before adding one for the line. Done when unit tests cover a list that names the line, one that does not, and an SMS member.

## 5. Room meetings

- [ ] 5.1 Recognize the organizer as a host by an active iMessage binding with the same sender hash, skip claims and `맞아` for iMessage groups, and pass a null caller and organizer name so room lines use their nameless forms. Done when `kakaotalk-room-commands.test.ts` and `room-lines.test.ts` cover an iMessage linked host's start, a non-organizer's `2번으로 확정`, `Thyme 맞아` recording no identity, and an introduction and an organizer line with no name.
- [ ] 5.2 Run room meetings in iMessage groups only in `meetings` mode. Done when integration tests show a call starting a meeting with no host in `meetings` mode, the group conversation answering the same call in `chat` mode, and room posts stopping while the meeting stays open on its link when the switch is turned off mid-meeting.
- [ ] 5.3 Add a Playwright test that takes an iMessage group meeting with no host from the call to the organizer's confirmation against the Photon stand-in. Done when `npm run test:e2e` passes with it.

## 6. Documents and checks

- [ ] 6.1 Update the privacy policy page and its Korean text, the PRD (FR-26, FR-45, AC-17 and the release-scope lines), the provider setup (`IMESSAGE_GROUPS`), the agent configuration's Host iMessage row and the decision log, and regenerate their `ko/` mirrors. Done when each names iMessage groups and `npm run check` passes.
- [ ] 6.2 Run `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, the iMessage and KakaoTalk integration tests and `openspec validate imessage-group-chats --strict`, and report any that cannot run.
