# Tasks

## 1. Fixes

- [x] 1.1 Let a host's yes in their own chat end an unfinished web participation of the same address and take its place, and refuse the join before any picture when that address is already done. Verified by `group-meetings-follow-ups.test.ts`: the yes after a web start with the host's own Google account, which records them on the web request (failed before the fix), no picture for an address done on the web (failed before the fix), and the web confirmation and the yes at once in both orders, forced with a held group lock.
- [x] 1.2 Take the join's stored times and fingerprint over the whole date range and show only the times ahead. Verified by `group-meetings-follow-ups.test.ts`: a yes forty minutes after the picture joins (failed before the fix), the picture starts at the next quarter hour, and a changed calendar still sends a new picture.
- [x] 1.3 End a closed group nobody is left in and tell the host once (`group_lapse`). Verified by `group-meetings-follow-ups.test.ts`: nothing happens while one participant is left, the group ends when the last one's request expires, the notice names no participant, the group is no longer listed or bookable, a group everyone left before the options were found gets that notice and no options message, and a group whose choice is undone after everyone left ends too (all three failed before the fix). The check under the lock for people who leave while the options are being found has no test of its own.
- [x] 1.4 Review fixes: the reviewer found that the Google return records the host on the web request, so the first version of 1.1 was still refused outside the test's fixture; that a released reservation left an empty group `closed`; and that people leaving during the option search still got an options message. Fixed, with the fixture now using the host's real Google subject.

## 2. Documents

- [x] 2.1 Update `documentations/user_experience/07_group_meeting_flow.md` with the three behaviors.

## 3. Decisions

- [ ] 3.1 The team answers [Q1](proposal.md#q1-how-long-does-a-done-participants-request-live-after-the-group-closes) and [Q2](proposal.md#q2-may-the-three-options-in-the-hosts-notice-overlap). Each answer other than "keep" is implemented in this change before it is archived, with its requirement.

## 4. Acceptance

- [ ] 4.1 A teammate reviews and approves the pull request, and the checks pass.
