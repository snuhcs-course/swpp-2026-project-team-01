# Design

## 1. What was confirmed

Each item was checked on `main` at c2949335 before it was designed. The tests named here fail with their fix reverted.

| Item | Where | Evidence |
|---|---|---|
| Unfinished web participation blocks the account join | Continuing with Google on the web records the host on the request (`recordHostProfileMatch`), so `confirmJoin` in `lib/server/group-account-join.ts` took the unfinished participation for an answer already given (`joinedRequest`). Without that record, `identifyDraft` in `lib/server/request-start.ts` refused a second open request of the address (`group_already_joined`). Either way the picture had already been sent and answered | `group-meetings-follow-ups.test.ts`, "ends the unfinished web participation and takes its place on the yes": the yes answered `joined: false` |
| A yes refused as stale by the clock | `prepare` cut the open times at the current instant, rounded up to the 15-minute grid, and built the stored gaps and the fingerprint from them, so the first gap's end moved with the clock whenever the instant was inside an open time | "joins with the picture last sent when only the time passed": a yes forty minutes later answered with a new picture |
| A closed group nobody is left in | `reserveChoice` in `lib/server/group-close.ts` answers `not_closed` with no done participant; nothing changed the group's state, and `readGroupProgress` and `hostGroup` kept listing it | "ends once its last done participant's request expired, and tells the host once": the group stayed `closed` |
| Seven days after the close | `closeGroup` in `lib/server/group-meetings.ts` sets `expires_at` to seven days (`GROUP_REQUEST_LIFETIME_DAYS`); the `request_expiry` job then closes the request and sends `status_expired` | Code path only; a product decision ([Q1](proposal.md#q1-how-long-does-a-done-participants-request-live-after-the-group-closes)) |
| Three overlapping times | `findGroupOptions` in `lib/server/group-options.ts` passes its rank to `spreadOrder` as the tier; within a tier on one day, times closer than two hours keep their start order | Code path only, and the specification asks for exactly this; a product decision ([Q2](proposal.md#q2-may-the-three-options-in-the-hosts-notice-overlap)) |

## 2. One address, two ways in

A group is joined only with Google or from a host's own chat, so an address on a participant request is a verified one, and two participations under one address are the same person's. The yes in the chat is the later and the explicit act, so it wins over a participation left unfinished on the web.

Under the group's row lock, which every participant step takes first, the yes reads the account's open participations and locks them: those under its address, and those the Google return recorded as this host's.

- One that is done stands. The yes is refused, and `join_group_meeting` now checks this before it sends a picture, so nobody is asked a question whose yes would be refused.
- One that is not done is closed as withdrawn, which ends its Calendar grant, and the new participation is made as before. Its browser tab then shows a closed request.

The web confirmation and the yes can arrive together. Both wait for the group's lock, so one goes first: if the confirmation does, the web answer stands and the yes is refused; if the yes does, the confirmation finds its request closed. `group-meetings-follow-ups.test.ts` forces both orders with a held group lock.

Rejected: moving the web participation's answers into the account join. The two were answered differently (calendars chosen on the web, conflict calendars and meeting hours in the chat), and the person confirmed only the picture.

## 3. A picture that the clock does not change

The join computes the open times twice from the same calendar read: over the whole date range, and from now. The stored unavailable times and the fingerprint come from the first; the picture and its question come from the second. An open time already past may therefore be stored as open. It is never offered, because the close searches from its own now. What the yes confirms is the picture last sent or a later part of it.

The join's clock is now the close dependencies' `now`, as the choice's is, so a test can move it.

Rejected: storing the instant the picture was made and recomputing at it. It needs a column or a longer tool input, and the model would have to carry it.

## 4. Ending a group nobody is left in

`closeRequest` in `lib/server/request-lifecycle.ts` is the one place a request closes. When it closes a done participant's request for any reason but a booking, it publishes a `group_lapse` job keyed by the group and the request. It locks nothing of the group: the caller holds the request, and the group is always locked before its requests.

The job locks the group. If the group is `closed` and no participant counts any more (`ACTIVE_PARTICIPANT`), it becomes `cancelled`, a state the table already has, and the host's linked conversation gets one notice (`group-lapse:{group}`), which names the group by its purpose and reference and no participant. In every other case the job does nothing: a group still collecting can fill again, and a group being booked or booked is settled by its choice, which records what the calendar holds. A choice that is undone (`releaseChoice`) returns the group to `closed`; if nobody counts in it then, the participants' own jobs have already run, so the release publishes the job again under the reservation's attempt.

The close job makes the same check before it looks for options, and again under the group's lock before it stores them, so a group whose done participants all left between the close and the job, or while the options were being found, ends with that one notice and no options message.

The cancellation and the notice are written in one transaction, as the options and their notice are: a notice that cannot be recorded leaves the group `closed` and the job retries.

Rejected: ending the group inside `closeRequest`. The expiry job holds the request and would then wait for the group, while a booking holds the group and closes its requests: a deadlock.

Rejected: a new `expired` group state. `cancelled` was unused and says the same thing; no migration is needed.

## Open questions

The two product questions are in the [proposal](proposal.md#open-questions).
