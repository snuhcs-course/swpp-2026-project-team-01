# Proposal

Tracking issue: #527 (follows #486)

## Why

The [`group-scheduling`](../archive/2026-11-29-group-scheduling/proposal.md) change was archived on 2026-11-29 with three defects listed as left for later ([its design, section 8](../archive/2026-11-29-group-scheduling/design.md#8-second-review-fixes-2026-11-29)) and two points found afterwards that change what a host or a participant experiences. Each was confirmed on `main` at c2949335 before anything was designed ([design 1](design.md#1-what-was-confirmed)).

## What Changes

Three fixes, implemented in this change:

- **An unfinished web participation no longer blocks the same person's join from their own chat.** A host who opened another host's group link, continued with Google and left can still send the link in their linked messenger and say yes. The yes ends the unfinished web participation as withdrawn and takes its place. A participation they finished on the web stands: the link sent in the chat then sends no picture and says the address has already answered.
- **A yes is not refused only because time passed.** The picture of a joining host's open times is the one last sent until their calendar, hours, commitments, usual place or travel mode change. The picture still shows only the times ahead.
- **A closed group nobody is left in ends.** When every done participant of a closed group has withdrawn or their request has expired, the group ends as cancelled, is no longer among the groups waiting for a choice, and the host gets one message saying it was closed without a booking. When everyone left before the options were found, that message replaces the options message.

Two points are not implemented here. They are [open questions](#open-questions) for the team, each with options and a recommendation.

## Capabilities

### Modified Capabilities

- `group-scheduling`: "A host joins another host's group from their own chat" gains the address rule and the rule that time alone does not make a picture stale. A new requirement, "A closed group nobody is left in ends", is added.

## Impact

- `lib/server/group-account-join.ts`: the stored times and the fingerprint cover the whole date range, the picture only what is ahead; the yes withdraws an unfinished participation of the same address under the group's lock; a finished one is refused before any picture.
- `lib/server/request-lifecycle.ts`: closing a done group participant's request for any reason but a booking publishes a `group_lapse` job.
- `lib/server/group-close.ts`, `lib/server/job-handlers.ts`: the `group_lapse` handler, and the close job's check for a group nobody is left in.
- No schema change: `group_meetings.state` already allows `cancelled`.
- `documentations/user_experience/07_group_meeting_flow.md`: the three behaviors above.

## Open questions

### Q1. How long does a done participant's request live after the group closes?

Today the close gives every done participant's request seven days ([archived design 2 and 7](../archive/2026-11-29-group-scheduling/design.md#2-the-shared-link)), whatever the group's date range, and the expiry sends that participant the ordinary "your request expired" notice. A host who chooses on day eight books with fewer people, or, once everyone is gone, with nobody. This change makes the last case visible (the group ends and the host is told) and changes nothing else.

| Option | What happens | Cost |
|---|---|---|
| A. Keep seven days | As today | A group for three weeks ahead loses its people after one; participants who were told an invitation will come get an expiry notice instead |
| B. The group's date range bounds it (recommended) | A done participant's request lives until the end of the group's last date. After that no option can be booked, the requests expire together and the group ends with the one message this change adds | A participant's request, and with it their unused Calendar grant and messenger binding, stays open up to 31 days longer than today |
| C. B, and the host is reminded once before the range ends | As B, with one more notice | One more message kind to write and time |

Recommendation: **B**. The specification already says a participant's request does not expire while the group is open; the same reason holds until the host can no longer choose. If the longer-lived Calendar grant is not acceptable, pair B with ending a participant's grant when they are done, which the product owner left out on 2026-11-27 ([archived design 7](../archive/2026-11-29-group-scheduling/design.md#7-review-fixes-2026-11-29), "Not done"); the close and the booking never read it again. Whichever is chosen, the notice a group participant gets at expiry should say the group meeting was not booked, not that "your request expired".

### Q2. May the three options in the host's notice overlap?

The options are ordered by rank (how many participants' volunteered preferred hours a time falls in) and spread within a rank, and the spread never moves a time across a rank ([`meeting-feasibility`](../../specs/meeting-feasibility/spec.md), "Offered times spread across the range"). When one participant's preferred hours leave a single afternoon in the top rank, the first three options are that afternoon's first three grid times: 15:30, 15:45 and 16:00 for a one-hour meeting. The host is offered one choice three times, and better-spread times wait behind "more".

| Option | What the host sees | Cost |
|---|---|---|
| A. Keep | 15:30, 15:45, 16:00 | As today |
| B. No two shown options overlap while another option exists (recommended) | 15:30, then the best-ranked times that overlap none already shown, from a lower rank if the top rank has no more; the skipped times come first when the host asks for more | The first message no longer follows rank strictly, so a time outside someone's preferred hours can be shown before one inside them |
| C. Step by the meeting's length within a rank | 15:30, 16:30, then the next rank | Still clusters in one afternoon; hides 15:45 and 16:00 until asked |

Recommendation: **B**, for the group notice only, in `lib/server/group-options.ts`. Preferred hours are a soft preference of some participants, and the host picks for everyone. It changes "Host told when the group closes" and is an exception to the spread rule, so it needs the team's yes before it is written as a requirement.
