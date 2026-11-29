# Tasks

## 1. Schema

- [x] 1.1 Add `group_meetings`, `requests.group_meeting_id` and the participant's confirmed intervals with their places, usual place and travel mode, with the shared link stored by hash. Exempt open groups' participant requests and booking links from expiry. Generate the migration and verify `supabase db reset --local` and pgTAP tests for the RLS and the link hash.

## 2. Host chat

- [x] 2.1 Add host chat tools to create and close a group, allowed only on a linked messenger turn. Verify integration tests for a created group, a missing term, a web turn and an early close with and without done participants. Verified by `group-meetings-steps.test.ts` (the created group's terms, a call without dates creating nothing, every group tool refused on a web turn), `group-meetings.test.ts` (an early close with and without a done participant) and `group-meetings-concurrency.test.ts` (an early close while a participant finishes, in either order). That Thyme asks once for a missing term is the instructions' behavior; no test runs the model.
- [x] 2.2 Leave participant requests out of the host's request lists, counts, dashboard and notices, and add a host chat tool for the group's progress. Verify integration tests for a done participant missing from the list and a progress answer.
- [x] 2.3 Update `agent/instructions/host-imessage.ts` for the group requests.

## 3. Participant flow

- [x] 3.1 Open the shared link into a participant request, continue a returning person's request, and show a closed link. Verify integration tests for full, closed and repeated opens. Verified by `group-meetings-steps.test.ts` (one tab opening twice and returning after the close reaches one request, an abandoned open takes no place, a closed and a full group start nothing), `group-meetings.test.ts` (a reopened tab, the same account in another tab), `group-meetings-concurrency.test.ts` (two opens for the last place, an open as it is taken, one account in two tabs at once) and `guest-start.test.tsx` (the closed screen). The page's own open check in `apps/web/app/g/[token]/page.tsx` is not exercised by a test.
- [x] 3.2 Require Calendar on participant requests and refuse term changes in the guest tools. Verify integration tests for an unchecked Calendar scope and a length change. Verified by `group-meetings-steps.test.ts` (an unchecked Calendar scope stays on the Calendar card, with the skip command and the answers refused, until Calendar is connected; a length change in words or on the details card changes nothing).
- [x] 3.5 Let a host who uses the service join another host's group from their linked messenger with one picture and one yes (`join_group_meeting`). Verify an integration test for the picture, a correction, a stale yes, the yes and the options.
- [x] 3.3 Add the one question, stored commitments (preferred hours only when volunteered), and the review of unavailable times. Verify unit tests that no event title or attendee is stored, and integration tests for a correction, a confirmation and a change after done. Verified by `group-participants.test.ts` (no title, attendee or description in the listed times), `group-meetings-steps.test.ts` (the answer stored, no hours unless given, a correction shown again with the earlier list refused, the confirmed times stored with their places and no title, a change after done refused), `group-meetings.test.ts` (a calendar changed under a shown review) and `group-meetings-concurrency.test.ts` (an answer during the last confirmation or a booking). Asking for hours only when volunteered is the instructions' behavior; no test runs the model.
- [x] 3.4 Update `agent/instructions/requester.ts` for the participant step order.

## 4. Close and choice

- [x] 4.1 Compute options over the host and every participant with `lib/server/feasibility.ts`, using the confirmed intervals and places without reading participant calendars: time-and-place pairs with everyone's travel legs, the place tiers, online options and the most-fitting fallback. Verify unit tests for the scenarios of "Host told when the group closes".
- [x] 4.2 Find points between participants' places with Google Geocoding and Places. Verify unit tests with a stubbed lookup and a failed lookup.
- [x] 4.3 Send the host's close notice and answer requests for more times. Verify integration tests through the messenger stand-in. Verified by `group-meetings-steps.test.ts` (one notice sent through the iMessage stand-in with three options and the group's ref, the rest on request, an option not yet shown refused) and `group-meetings.test.ts` (one notice after a failed, retried and repeated close job, with no participant's place in it).
- [x] 4.4 Book the chosen option as one event at its place or with Google Meet, with every participant as an attendee, rechecking only the host's calendars, and close the participant requests. Verify integration tests for a fitting time, a time one participant cannot make, a host-busy time and a repeated choice. Verified by `group-meetings.test.ts` (a fitting time for five after a lost response, a repeated choice), `group-meetings-steps.test.ts` (an online option one participant cannot make, booked with Meet and everyone invited while only the host's calendar is read; a host-busy time; a repeated choice) and `group-meetings-concurrency.test.ts` (the same and different options chosen at once, a booking while a participant writes).
- [x] 4.5 Review fixes (design 7): regenerate the migration after #499's, register the group tools in the account session as deferred tools, leave group participations out of the account's sent-request reads, allow one open participation per address, leave withdrawn participants out of counts, options and invitations, record a retried choice from what the calendar holds, call Google with no group lock held, and send a KakaoTalk join as text. Verified by `group-meetings.test.ts` (5), `kakaotalk-relay.test.ts`, pgTAP `group_meetings.test.sql` (14) and unit tests.
- [x] 4.6 Second review fixes (design 8): name a group by its ref and refuse a number alone when several wait, give a reservation an owner and an in-flight window, record an existing event from any state, leave the group's own event out of the host's busy time, move to a new event ID after a deleted event, lock the group before a participant's request, never revise a closed participation into a one-to-one request, and list every open range in the KakaoTalk join text. Verified by `group-meetings.test.ts` (8; the six new checks each fail with their fix reverted) and `channel-texts.test.ts`.

## 5. Documents

- [x] 5.1 Add the group stories to `documentations/user_experience/02_user_stories.md`, a group flow page under `documentations/user_experience/`, and the feature to `documentations/02_product_requirements.md`.

## 6. Release

- [ ] 6.1 Teammate review. Not done for #504: it was merged on 2026-11-29 on the repository owner's word, with no approval and with the `Check` workflow disabled. The pull request that archives this change is where a teammate reviews it.
